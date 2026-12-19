import crypto from 'node:crypto';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { adminApp, adminDb, hasAdminCredentials } from '../config/firebaseAdmin.js';
import {
  computeEffectiveReminderStatus,
  computeExpectedReminders,
  sanitizeReminderPreferences,
  toMillisSafe,
} from '../utils/reminderEngine.js';

const MAX_NOTIFICATION_ATTEMPTS = 3;
const RETRY_BACKOFF_MINUTES = [2, 5, 15];

function makeEventId() {
  return `EVT-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

async function getUserPreferences(userId) {
  const snap = await adminDb.collection('reminderPreferences').doc(userId).get();
  return sanitizeReminderPreferences(snap.exists ? snap.data() : {}, 'UTC');
}

/**
 * Idempotently generates reminders for a specific user (or all active users when userId is omitted)
 * from existing active medicineSchedules and medicines.
 */
export async function syncRemindersForUser(userId, { nowMs = Date.now(), daysAhead = 1 } = {}) {
  if (!hasAdminCredentials || !adminDb) {
    return { generated: 0, updated: 0, cleaned: 0 };
  }

  const [medsSnap, schSnap, existingSnap, prefs] = await Promise.all([
    adminDb.collection('medicines').where('patientId', '==', userId).get(),
    adminDb.collection('medicineSchedules').where('patientId', '==', userId).get(),
    adminDb.collection('medicineReminders').where('userId', '==', userId).get(),
    getUserPreferences(userId),
  ]);

  const medicineMap = {};
  medsSnap.forEach((docSnap) => {
    const data = docSnap.data();
    medicineMap[docSnap.id] = { id: docSnap.id, ...data };
    if (data.medicineId) medicineMap[data.medicineId] = { id: docSnap.id, ...data };
  });

  const schedules = schSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const expected = computeExpectedReminders({
    schedules,
    medicineMap,
    defaultTimezone: prefs.timezone,
    missedWindowMinutes: prefs.missedWindowMinutes,
    nowMs,
    daysBack: 0,
    daysAhead,
  });

  const existingById = {};
  existingSnap.forEach((d) => {
    existingById[d.id] = { id: d.id, ...d.data() };
  });

  const expectedIdSet = new Set(expected.map((c) => c.reminderId));
  const batch = adminDb.batch();
  let generated = 0;
  let updated = 0;
  let cleaned = 0;

  // 1. Create missing reminders idempotently
  for (const cand of expected) {
    if (existingById[cand.reminderId]) continue;

    const ref = adminDb.collection('medicineReminders').doc(cand.reminderId);
    batch.set(ref, {
      reminderId: cand.reminderId,
      userId: cand.userId,
      medicineId: cand.medicineId,
      scheduleId: cand.scheduleId,
      localDate: cand.localDate,
      scheduledTime: cand.scheduledTime,
      scheduledAt: Timestamp.fromMillis(cand.scheduledAtMs),
      timezone: cand.timezone,
      status: cand.initialStatus,
      snoozedUntil: null,
      snoozeCount: 0,
      takenAt: null,
      skippedAt: null,
      missedAt: cand.initialStatus === 'missed' ? Timestamp.fromMillis(nowMs) : null,
      confirmedBy: null,
      skipReason: '',
      notificationStatus: cand.initialStatus === 'missed' ? 'skipped' : 'pending',
      notificationAttempts: 0,
      lastNotifiedAt: null,
      nextRetryAt: null,
      lastNotificationError: '',
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    generated += 1;
  }

  // 2. Refresh live statuses on non-terminal reminders and clean up future orphaned reminders
  //    whose medicine/schedule was paused, completed, discontinued, or rescheduled.
  for (const existing of Object.values(existingById)) {
    const isTerminal = existing.status === 'taken' || existing.status === 'skipped';
    if (isTerminal) continue;

    const med = medicineMap[existing.medicineId];
    const sch = schedules.find((s) => (s.scheduleId || s.id) === existing.scheduleId);
    const scheduledAtMs = toMillisSafe(existing.scheduledAt);
    const isFutureOrActive = existing.status !== 'missed' && scheduledAtMs >= nowMs - 60000;

    if (
      isFutureOrActive &&
      (!med || med.status !== 'active' || !sch || sch.status !== 'active' || !expectedIdSet.has(existing.id))
    ) {
      if (existing.status === 'upcoming' || existing.status === 'snoozed') {
        batch.delete(adminDb.collection('medicineReminders').doc(existing.id));
        cleaned += 1;
        continue;
      }
    }

    const nextStatus = computeEffectiveReminderStatus(existing, {
      nowMs,
      missedWindowMinutes: prefs.missedWindowMinutes,
    });
    if (nextStatus !== existing.status) {
      const patch = {
        status: nextStatus,
        updatedAt: FieldValue.serverTimestamp(),
      };
      if (nextStatus === 'missed') {
        patch.missedAt = FieldValue.serverTimestamp();
      }
      batch.update(adminDb.collection('medicineReminders').doc(existing.id), patch);

      const eventId = makeEventId();
      batch.set(adminDb.collection('reminderEvents').doc(eventId), {
        eventId,
        reminderId: existing.id,
        userId: existing.userId,
        medicineId: existing.medicineId,
        scheduleId: existing.scheduleId,
        eventType: nextStatus === 'missed' ? 'missed' : 'due',
        actorId: 'system',
        previousStatus: existing.status,
        newStatus: nextStatus,
        metadata: {},
        timestamp: FieldValue.serverTimestamp(),
      });
      updated += 1;
    }
  }

  if (generated > 0 || updated > 0 || cleaned > 0) {
    await batch.commit();
  }

  return { generated, updated, cleaned };
}

/**
 * Dispatches real FCM push notifications with retry tracking & stale token deactivation.
 */
export async function deliverNotificationForReminder(reminder, medicine, prefs) {
  if (!hasAdminCredentials || !adminDb || !adminApp) {
    return { sent: false, reason: 'admin_sdk_unconfigured' };
  }
  if (!prefs?.notificationsEnabled) {
    return { sent: false, reason: 'notifications_disabled' };
  }

  const tokensSnap = await adminDb
    .collection('notificationTokens')
    .where('userId', '==', reminder.userId)
    .where('active', '==', true)
    .get();

  const tokenDocs = tokensSnap.docs.filter((d) => typeof d.data().token === 'string' && d.data().token.length >= 10);
  if (tokenDocs.length === 0) {
    return { sent: false, reason: 'no_active_tokens' };
  }

  const tokens = tokenDocs.map((d) => d.data().token);
  const title = `Medicine Reminder: ${medicine?.medicineName || 'Scheduled Medicine'}`;
  const body = `${medicine?.strength ? `${medicine.strength} · ` : ''}${
    medicine?.dosageInstructions || 'Time to take your scheduled medicine.'
  } (${reminder.scheduledTime})`;

  try {
    const messaging = getMessaging(adminApp);
    const response = await messaging.sendEachForMulticast({
      tokens,
      notification: { title, body },
      data: {
        reminderId: reminder.reminderId || reminder.id,
        medicineId: reminder.medicineId,
        scheduledTime: reminder.scheduledTime || '',
        status: reminder.status || 'due',
        url: '/reminders',
      },
      webpush: {
        fcmOptions: { link: '/reminders' },
        notification: {
          title,
          body,
          tag: reminder.reminderId || reminder.id,
          renotify: true,
          requireInteraction: true,
        },
      },
    });

    const batch = adminDb.batch();
    const invalidCodes = new Set([
      'messaging/registration-token-not-registered',
      'messaging/invalid-registration-token',
    ]);

    response.responses.forEach((res, idx) => {
      if (!res.success && invalidCodes.has(res.error?.code)) {
        batch.update(tokenDocs[idx].ref, {
          active: false,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    });

    const attempts = Number(reminder.notificationAttempts || 0) + 1;
    const reminderRef = adminDb.collection('medicineReminders').doc(reminder.reminderId || reminder.id);

    if (response.successCount > 0) {
      batch.update(reminderRef, {
        notificationStatus: 'sent',
        notificationAttempts: attempts,
        lastNotifiedAt: FieldValue.serverTimestamp(),
        nextRetryAt: null,
        lastNotificationError: '',
        updatedAt: FieldValue.serverTimestamp(),
      });
      const eventId = makeEventId();
      batch.set(adminDb.collection('reminderEvents').doc(eventId), {
        eventId,
        reminderId: reminder.reminderId || reminder.id,
        userId: reminder.userId,
        medicineId: reminder.medicineId,
        scheduleId: reminder.scheduleId,
        eventType: 'notification_sent',
        actorId: 'system',
        previousStatus: reminder.status,
        newStatus: reminder.status,
        metadata: { successCount: response.successCount, failureCount: response.failureCount },
        timestamp: FieldValue.serverTimestamp(),
      });
      await batch.commit();
      return { sent: true, successCount: response.successCount };
    }

    const firstErr = response.responses.find((r) => !r.success)?.error?.message || 'FCM delivery failed';
    const canRetry = attempts < MAX_NOTIFICATION_ATTEMPTS;
    const delayMin = RETRY_BACKOFF_MINUTES[Math.min(attempts - 1, RETRY_BACKOFF_MINUTES.length - 1)];

    batch.update(reminderRef, {
      notificationStatus: canRetry ? 'retrying' : 'failed',
      notificationAttempts: attempts,
      nextRetryAt: canRetry ? Timestamp.fromMillis(Date.now() + delayMin * 60000) : null,
      lastNotificationError: firstErr.slice(0, 300),
      updatedAt: FieldValue.serverTimestamp(),
    });
    await batch.commit();
    return { sent: false, error: firstErr, retrying: canRetry };
  } catch (err) {
    const attempts = Number(reminder.notificationAttempts || 0) + 1;
    const canRetry = attempts < MAX_NOTIFICATION_ATTEMPTS;
    const delayMin = RETRY_BACKOFF_MINUTES[Math.min(attempts - 1, RETRY_BACKOFF_MINUTES.length - 1)];
    await adminDb
      .collection('medicineReminders')
      .doc(reminder.reminderId || reminder.id)
      .update({
        notificationStatus: canRetry ? 'retrying' : 'failed',
        notificationAttempts: attempts,
        nextRetryAt: canRetry ? Timestamp.fromMillis(Date.now() + delayMin * 60000) : null,
        lastNotificationError: String(err.message || err).slice(0, 300),
        updatedAt: FieldValue.serverTimestamp(),
      });
    return { sent: false, error: err.message, retrying: canRetry };
  }
}

/**
 * Background sweep invoked periodically when ENABLE_REMINDER_WORKER=true.
 */
export async function runReminderSweep(nowMs = Date.now()) {
  if (!hasAdminCredentials || !adminDb) {
    return { processedUsers: 0, notificationsSent: 0 };
  }

  const activeSchSnap = await adminDb
    .collection('medicineSchedules')
    .where('status', '==', 'active')
    .get();

  const userIds = [...new Set(activeSchSnap.docs.map((d) => d.data().patientId).filter(Boolean))];
  for (const uid of userIds) {
    await syncRemindersForUser(uid, { nowMs, daysAhead: 1 });
  }

  const dueSnap = await adminDb
    .collection('medicineReminders')
    .where('status', '==', 'due')
    .get();

  let notificationsSent = 0;
  for (const docSnap of dueSnap.docs) {
    const rem = { id: docSnap.id, ...docSnap.data() };
    const status = rem.notificationStatus || 'pending';
    const nextRetryMs = toMillisSafe(rem.nextRetryAt);
    const shouldSend =
      status === 'pending' || (status === 'retrying' && (!nextRetryMs || nextRetryMs <= nowMs));
    if (!shouldSend) continue;

    const [medSnap, prefs] = await Promise.all([
      adminDb.collection('medicines').doc(rem.medicineId).get(),
      getUserPreferences(rem.userId),
    ]);
    if (!medSnap.exists || medSnap.data().status !== 'active') continue;
    const result = await deliverNotificationForReminder(rem, medSnap.data(), prefs);
    if (result.sent) notificationsSent += 1;
  }

  return { processedUsers: userIds.length, notificationsSent };
}
