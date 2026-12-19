import crypto from 'node:crypto';
import { initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { onDocumentCreated, onDocumentWritten } from 'firebase-functions/v2/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import {
  computeEffectiveReminderStatus,
  computeExpectedReminders,
  toMillisSafe,
} from './src/reminderEngine.js';

initializeApp();
const db = getFirestore();
const messaging = getMessaging();

const MAX_NOTIFICATION_ATTEMPTS = 3;
const RETRY_BACKOFF_MINUTES = [2, 5, 15];

function makeEventId() {
  return `EVT-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

async function getPrefsForUser(userId) {
  const snap = await db.collection('reminderPreferences').doc(userId).get();
  const data = snap.exists ? snap.data() : {};
  return {
    notificationsEnabled: data.notificationsEnabled !== false,
    missedWindowMinutes: Number(data.missedWindowMinutes) || 60,
    timezone: data.timezone || 'UTC',
    notifyOnDue: data.notifyOnDue !== false,
    notifyOnSnoozeEnd: data.notifyOnSnoozeEnd !== false,
    notifyOnMissed: data.notifyOnMissed !== false,
  };
}

async function syncUserReminders(userId, nowMs = Date.now()) {
  const [medsSnap, schSnap, existingSnap, prefs] = await Promise.all([
    db.collection('medicines').where('patientId', '==', userId).get(),
    db.collection('medicineSchedules').where('patientId', '==', userId).get(),
    db.collection('medicineReminders').where('userId', '==', userId).get(),
    getPrefsForUser(userId),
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
    daysAhead: 2,
  });

  const existingIds = new Set(existingSnap.docs.map((d) => d.id));
  const expectedIds = new Set(expected.map((c) => c.reminderId));
  const batch = db.batch();
  let writes = 0;

  for (const cand of expected) {
    if (existingIds.has(cand.reminderId)) continue;
    batch.set(db.collection('medicineReminders').doc(cand.reminderId), {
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
    writes += 1;
  }

  // Clean up future unconfirmed reminders for discontinued/completed/edited schedules
  for (const docSnap of existingSnap.docs) {
    const rem = docSnap.data();
    if (rem.status !== 'upcoming' && rem.status !== 'snoozed') continue;
    const med = medicineMap[rem.medicineId];
    const sch = schedules.find((s) => (s.scheduleId || s.id) === rem.scheduleId);
    const scheduledAtMs = toMillisSafe(rem.scheduledAt);
    if (
      scheduledAtMs >= nowMs - 60000 &&
      (!med || med.status !== 'active' || !sch || sch.status !== 'active' || !expectedIds.has(docSnap.id))
    ) {
      batch.delete(docSnap.ref);
      writes += 1;
    }
  }

  if (writes > 0) {
    await batch.commit();
  }
}

async function getNotificationPrefsForUser(userId) {
  const snap = await db.collection('notificationPreferences').doc(userId).get();
  const data = snap.exists ? snap.data() : {};
  return {
    medicineReminders: data.medicineReminders !== false,
    missedMedicineAlerts: data.missedMedicineAlerts !== false,
    refillAlerts: data.refillAlerts !== false,
    familyUpdates: data.familyUpdates !== false,
    connectionRequests: data.connectionRequests !== false,
    medicineScheduleUpdates: data.medicineScheduleUpdates !== false,
    prescriptionUpdates: data.prescriptionUpdates !== false,
    permissionChanges: data.permissionChanges !== false,
    messageNotifications: data.messageNotifications !== false,
    hideSensitivePushPreviews: data.hideSensitivePushPreviews !== false,
  };
}

function isEventAllowedByPrefs(eventType, category, nPrefs) {
  if (eventType === 'reminder_missed' || eventType === 'missed') return nPrefs.missedMedicineAlerts;
  if (category === 'medicine') return nPrefs.medicineReminders;
  if (category === 'refill') return nPrefs.refillAlerts;
  if (category === 'family') return nPrefs.familyUpdates;
  if (category === 'medicine_update') {
    return eventType.includes('prescription')
      ? nPrefs.prescriptionUpdates
      : nPrefs.medicineScheduleUpdates;
  }
  if (category === 'connection') {
    return eventType.includes('permission') ? nPrefs.permissionChanges : nPrefs.connectionRequests;
  }
  if (category === 'message') return nPrefs.messageNotifications;
  return true;
}

function buildPushPreview({ title, body, category, eventType, hideSensitivePushPreviews }) {
  if (!hideSensitivePushPreviews) return { title, body };
  if (category === 'medicine') {
    if (eventType === 'reminder_missed' || eventType === 'missed') {
      return {
        title: 'Medi Alarm — Missed Reminder',
        body: 'A scheduled medicine reminder passed its confirmation window. Open Medi Alarm for details.',
      };
    }
    return {
      title: 'Medi Alarm — Medicine Reminder',
      body: 'You have a scheduled medicine reminder due. Open Medi Alarm to confirm.',
    };
  }
  if (category === 'family') {
    return {
      title: 'Medi Alarm — Care Circle Update',
      body: 'A connected user recorded a medicine activity update. Open Medi Alarm to view.',
    };
  }
  if (category === 'refill') {
    return {
      title: 'Medi Alarm — Refill Reminder',
      body: 'A tracked medicine may need a refill soon. Open Medi Alarm to review inventory details.',
    };
  }
  if (category === 'medicine_update') {
    return {
      title: 'Medi Alarm — Medicine Update',
      body: 'There is a medicine schedule or prescription update. Open Medi Alarm to view.',
    };
  }
  if (category === 'message') {
    return {
      title: 'Medi Alarm — New Message',
      body: 'You received a new message from a connected user. Open Medi Alarm to read.',
    };
  }
  return { title, body };
}

async function createAndPushNotification({
  recipientId,
  actorId = 'system',
  title,
  message,
  category,
  eventType,
  actionUrl = '/notifications',
  entityRef = null,
  dedupeKey,
}) {
  if (!recipientId) return;
  const nPrefs = await getNotificationPrefsForUser(recipientId);
  if (!isEventAllowedByPrefs(eventType, category, nPrefs)) return;

  const safeKey = String(dedupeKey || `${eventType}_${Date.now()}`)
    .replace(/[^A-Za-z0-9_-]/g, '_')
    .slice(0, 90);
  const notificationId = `${recipientId}_${safeKey}`;
  const notifRef = db.collection('notifications').doc(notificationId);
  const existsSnap = await notifRef.get();
  if (existsSnap.exists) return;

  await notifRef.set({
    notificationId,
    userId: recipientId,
    actorId,
    title: String(title).slice(0, 160),
    message: String(message).slice(0, 500),
    category,
    eventType,
    read: false,
    readAt: null,
    actionUrl,
    entityRef,
    pushStatus: 'pending',
    pushAttempts: 0,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });

  const tokensSnap = await db
    .collection('notificationTokens')
    .where('userId', '==', recipientId)
    .where('active', '==', true)
    .get();
  const tokenDocs = tokensSnap.docs.filter((d) => typeof d.data().token === 'string' && d.data().token.length >= 10);
  if (tokenDocs.length === 0) {
    await notifRef.update({ pushStatus: 'skipped', updatedAt: FieldValue.serverTimestamp() });
    return;
  }

  const pushCopy = buildPushPreview({
    title,
    body: message,
    category,
    eventType,
    hideSensitivePushPreviews: nPrefs.hideSensitivePushPreviews,
  });

  try {
    const response = await messaging.sendEachForMulticast({
      tokens: tokenDocs.map((d) => d.data().token),
      notification: pushCopy,
      data: { notificationId, category, eventType, url: actionUrl },
      webpush: {
        fcmOptions: { link: actionUrl },
        notification: { title: pushCopy.title, body: pushCopy.body, tag: notificationId },
      },
    });

    const invalidCodes = new Set([
      'messaging/registration-token-not-registered',
      'messaging/invalid-registration-token',
    ]);
    const batch = db.batch();
    response.responses.forEach((res, idx) => {
      if (!res.success && invalidCodes.has(res.error?.code)) {
        batch.update(tokenDocs[idx].ref, { active: false, updatedAt: FieldValue.serverTimestamp() });
      }
    });
    batch.update(notifRef, {
      pushStatus: response.successCount > 0 ? 'sent' : 'failed',
      pushAttempts: 1,
      updatedAt: FieldValue.serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    await notifRef.update({
      pushStatus: 'failed',
      pushAttempts: 1,
      lastPushError: String(err.message || err).slice(0, 300),
      updatedAt: FieldValue.serverTimestamp(),
    });
  }
}

async function sendFcmForReminder(remDoc, medicine, prefs) {
  const rem = remDoc.data();
  if (!prefs.notificationsEnabled) return;

  const nPrefs = await getNotificationPrefsForUser(rem.userId);
  if (!nPrefs.medicineReminders) return;

  const tokensSnap = await db
    .collection('notificationTokens')
    .where('userId', '==', rem.userId)
    .where('active', '==', true)
    .get();

  const tokenDocs = tokensSnap.docs.filter((d) => typeof d.data().token === 'string' && d.data().token.length >= 10);
  if (tokenDocs.length === 0) return;

  const tokens = tokenDocs.map((d) => d.data().token);
  const pushCopy = buildPushPreview({
    title: `Medicine Reminder: ${medicine.medicineName}`,
    body: `${medicine.strength} · ${medicine.dosageInstructions} (${rem.scheduledTime})`,
    category: 'medicine',
    eventType: 'reminder_due',
    hideSensitivePushPreviews: nPrefs.hideSensitivePushPreviews,
  });
  const title = pushCopy.title;
  const body = pushCopy.body;

  const attempts = Number(rem.notificationAttempts || 0) + 1;

  try {
    const response = await messaging.sendEachForMulticast({
      tokens,
      notification: { title, body },
      data: {
        reminderId: remDoc.id,
        medicineId: rem.medicineId,
        scheduledTime: rem.scheduledTime || '',
        status: 'due',
        url: '/reminders',
      },
      webpush: {
        fcmOptions: { link: '/reminders' },
        notification: {
          title,
          body,
          tag: remDoc.id,
          renotify: true,
          requireInteraction: true,
        },
      },
    });

    const batch = db.batch();
    const invalidCodes = new Set([
      'messaging/registration-token-not-registered',
      'messaging/invalid-registration-token',
    ]);

    response.responses.forEach((res, idx) => {
      if (!res.success && invalidCodes.has(res.error?.code)) {
        batch.update(tokenDocs[idx].ref, { active: false, updatedAt: FieldValue.serverTimestamp() });
      }
    });

    if (response.successCount > 0) {
      batch.update(remDoc.ref, {
        notificationStatus: 'sent',
        notificationAttempts: attempts,
        lastNotifiedAt: FieldValue.serverTimestamp(),
        nextRetryAt: null,
        lastNotificationError: '',
        updatedAt: FieldValue.serverTimestamp(),
      });
      const eventId = makeEventId();
      batch.set(db.collection('reminderEvents').doc(eventId), {
        eventId,
        reminderId: remDoc.id,
        userId: rem.userId,
        medicineId: rem.medicineId,
        scheduleId: rem.scheduleId,
        eventType: 'notification_sent',
        actorId: 'system',
        previousStatus: rem.status,
        newStatus: 'due',
        metadata: { successCount: response.successCount, failureCount: response.failureCount },
        timestamp: FieldValue.serverTimestamp(),
      });
    } else {
      const canRetry = attempts < MAX_NOTIFICATION_ATTEMPTS;
      const delayMin = RETRY_BACKOFF_MINUTES[Math.min(attempts - 1, RETRY_BACKOFF_MINUTES.length - 1)];
      const errMsg = response.responses.find((r) => !r.success)?.error?.message || 'FCM send failed';
      batch.update(remDoc.ref, {
        notificationStatus: canRetry ? 'retrying' : 'failed',
        notificationAttempts: attempts,
        nextRetryAt: canRetry ? Timestamp.fromMillis(Date.now() + delayMin * 60000) : null,
        lastNotificationError: errMsg.slice(0, 300),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    const canRetry = attempts < MAX_NOTIFICATION_ATTEMPTS;
    const delayMin = RETRY_BACKOFF_MINUTES[Math.min(attempts - 1, RETRY_BACKOFF_MINUTES.length - 1)];
    await remDoc.ref.update({
      notificationStatus: canRetry ? 'retrying' : 'failed',
      notificationAttempts: attempts,
      nextRetryAt: canRetry ? Timestamp.fromMillis(Date.now() + delayMin * 60000) : null,
      lastNotificationError: String(error.message || error).slice(0, 300),
      updatedAt: FieldValue.serverTimestamp(),
    });
  }
}

/**
 * Cloud Scheduler (every 15 min): Idempotently generates today + tomorrow's reminders
 * for all active schedules across users in their configured IANA timezones.
 */
export const generateDailyReminders = onSchedule('every 15 minutes', async () => {
  const nowMs = Date.now();
  const activeSchedules = await db.collection('medicineSchedules').where('status', '==', 'active').get();
  const userIds = [...new Set(activeSchedules.docs.map((d) => d.data().patientId).filter(Boolean))];
  for (const uid of userIds) {
    await syncUserReminders(uid, nowMs);
  }
});

/**
 * Cloud Scheduler (every 1 min): Transitions upcoming/snoozed reminders to due or missed,
 * logs immutable reminderEvents, and dispatches FCM notifications with retry handling.
 */
export const processDueReminders = onSchedule('every 1 minutes', async () => {
  const nowMs = Date.now();
  const pendingSnap = await db
    .collection('medicineReminders')
    .where('status', 'in', ['upcoming', 'snoozed', 'due'])
    .get();

  const prefsCache = {};
  const medCache = {};

  for (const docSnap of pendingSnap.docs) {
    const rem = docSnap.data();
    if (!prefsCache[rem.userId]) {
      prefsCache[rem.userId] = await getPrefsForUser(rem.userId);
    }
    const prefs = prefsCache[rem.userId];
    const nextStatus = computeEffectiveReminderStatus(rem, {
      nowMs,
      missedWindowMinutes: prefs.missedWindowMinutes,
    });

    if (nextStatus !== rem.status) {
      const batch = db.batch();
      const patch = { status: nextStatus, updatedAt: FieldValue.serverTimestamp() };
      if (nextStatus === 'missed') patch.missedAt = FieldValue.serverTimestamp();
      if (nextStatus === 'due') {
        patch.notificationStatus = 'pending';
        patch.notificationAttempts = 0;
        patch.nextRetryAt = null;
      }
      batch.update(docSnap.ref, patch);

      const eventId = makeEventId();
      batch.set(db.collection('reminderEvents').doc(eventId), {
        eventId,
        reminderId: docSnap.id,
        userId: rem.userId,
        medicineId: rem.medicineId,
        scheduleId: rem.scheduleId,
        eventType: nextStatus === 'missed' ? 'missed' : 'due',
        actorId: 'system',
        previousStatus: rem.status,
        newStatus: nextStatus,
        metadata: {},
        timestamp: FieldValue.serverTimestamp(),
      });
      await batch.commit();
    }

    if (nextStatus === 'due') {
      const notifStatus = nextStatus !== rem.status ? 'pending' : rem.notificationStatus || 'pending';
      const nextRetryMs = toMillisSafe(rem.nextRetryAt);
      const shouldNotify =
        notifStatus === 'pending' || (notifStatus === 'retrying' && (!nextRetryMs || nextRetryMs <= nowMs));

      if (shouldNotify) {
        if (!medCache[rem.medicineId]) {
          const mSnap = await db.collection('medicines').doc(rem.medicineId).get();
          medCache[rem.medicineId] = mSnap.exists ? mSnap.data() : null;
        }
        const med = medCache[rem.medicineId];
        if (med && med.status === 'active') {
          await sendFcmForReminder(docSnap, med, prefs);

          // Also create the deduplicated in-app Notification Center entry so every
          // scheduled dose (including after midnight daily reset) appears in the bell popup!
          await createAndPushNotification({
            recipientId: rem.userId,
            actorId: 'system',
            title: `Medicine Due: ${med.medicineName}`,
            message: `${med.strength ? `${med.strength} · ` : ''}${
              med.dosageInstructions || 'Time to take your scheduled medicine.'
            } (${rem.scheduledTime || ''})`,
            category: 'medicine',
            eventType: (rem.snoozeCount || 0) > 0 ? 'reminder_snoozed' : 'reminder_due',
            actionUrl: '/reminders',
            entityRef: { type: 'reminder', id: docSnap.id, medicineId: rem.medicineId },
            dedupeKey: `due_${docSnap.id}_s${rem.snoozeCount || 0}`,
          });
        }
      }
    }
  }
});

/**
 * Firestore trigger: Automatically synchronizes future reminders whenever a schedule changes.
 */
export const onMedicineScheduleWritten = onDocumentWritten(
  'medicineSchedules/{scheduleId}',
  async (event) => {
    const after = event.data?.after?.data();
    const before = event.data?.before?.data();
    const userId = after?.patientId || before?.patientId;
    if (!userId) return;
    await syncUserReminders(userId, Date.now());
  }
);

/**
 * Firestore trigger: Automatically stops future pending reminders when a medicine is completed/discontinued.
 */
export const onMedicineWritten = onDocumentWritten('medicines/{medicineId}', async (event) => {
  const after = event.data?.after?.data();
  const before = event.data?.before?.data();
  const userId = after?.patientId || before?.patientId;
  if (!userId) return;
  if (after?.status !== before?.status || after?.startDate !== before?.startDate || after?.endDate !== before?.endDate) {
    await syncUserReminders(userId, Date.now());
  }
});

/**
 * Firestore trigger: Permission-aware notifications when connection requests are created,
 * accepted, rejected, revoked, removed, or have permissions modified.
 */
export const onPatientAccessWritten = onDocumentWritten(
  'patientAccess/{accessId}',
  async (event) => {
    const before = event.data?.before?.data() || null;
    const after = event.data?.after?.data() || null;
    if (!after) return;

    const accessId = event.params.accessId;
    const ownerId = after.ownerId || after.patientId;
    const granteeId = after.granteeId || after.familyMemberId;
    if (!ownerId || !granteeId) return;

    if (!before && after.accessStatus === 'pending') {
      await createAndPushNotification({
        recipientId: ownerId,
        actorId: granteeId,
        title: 'New Connection Request',
        message: `${after.granteeName || 'A user'} requested to connect with your Medi Alarm account.`,
        category: 'connection',
        eventType: 'connection_request',
        actionUrl: '/connections',
        entityRef: { type: 'connection', id: accessId, ownerId },
        dedupeKey: `conn_req_${accessId}`,
      });
      return;
    }

    if (before && before.accessStatus !== after.accessStatus) {
      if (after.accessStatus === 'active') {
        await createAndPushNotification({
          recipientId: granteeId,
          actorId: ownerId,
          title: 'Connection Request Accepted',
          message: `${after.ownerName || 'A user'} accepted your connection request.`,
          category: 'connection',
          eventType: 'connection_accepted',
          actionUrl: `/connected/${ownerId}`,
          entityRef: { type: 'connection', id: accessId, ownerId },
          dedupeKey: `conn_acc_${accessId}`,
        });
      } else if (after.accessStatus === 'declined') {
        await createAndPushNotification({
          recipientId: granteeId,
          actorId: ownerId,
          title: 'Connection Request Declined',
          message: `${after.ownerName || 'A user'} declined your connection request.`,
          category: 'connection',
          eventType: 'connection_rejected',
          actionUrl: '/connections',
          entityRef: { type: 'connection', id: accessId, ownerId },
          dedupeKey: `conn_declined_${accessId}`,
        });
      } else if (after.accessStatus === 'revoked') {
        await createAndPushNotification({
          recipientId: granteeId,
          actorId: ownerId,
          title: 'Connection Access Revoked',
          message: `Your access to ${after.ownerName || 'a connected user'}'s profile was revoked.`,
          category: 'connection',
          eventType: 'connection_revoked',
          actionUrl: '/connections',
          entityRef: { type: 'connection', id: accessId, ownerId },
          dedupeKey: `conn_revoked_${accessId}`,
        });
      }
      return;
    }

    if (
      before &&
      after.accessStatus === 'active' &&
      JSON.stringify(before.permissions || {}) !== JSON.stringify(after.permissions || {})
    ) {
      await createAndPushNotification({
        recipientId: granteeId,
        actorId: ownerId,
        title: 'Permissions Updated',
        message: `${after.ownerName || 'A connected user'} updated your granted access permissions.`,
        category: 'connection',
        eventType: 'permission_updated',
        actionUrl: `/connected/${ownerId}`,
        entityRef: { type: 'connection', id: accessId, ownerId },
        dedupeKey: `perm_upd_${accessId}_${Math.floor(Date.now() / 60000)}`,
      });
    }
  }
);

/**
 * Firestore trigger: Permission-aware family notifications on Taken, Skipped, or Missed reminders.
 * Strictly checks accepted connection, receiveCareUpdates + viewReminderStatuses/viewReminderHistory,
 * and recipient's notificationPreferences before sending.
 */
export const onMedicineReminderWritten = onDocumentWritten(
  'medicineReminders/{reminderId}',
  async (event) => {
    const before = event.data?.before?.data() || null;
    const after = event.data?.after?.data() || null;
    if (!after || before?.status === after.status) return;
    if (!['taken', 'skipped', 'missed'].includes(after.status)) return;

    const ownerId = after.userId;
    const reminderId = event.params.reminderId;

    if (after.status === 'missed') {
      await createAndPushNotification({
        recipientId: ownerId,
        actorId: 'system',
        title: 'Missed Medicine Reminder',
        message: `A scheduled medicine reminder (${after.scheduledTime || ''}) passed its confirmation window.`,
        category: 'medicine',
        eventType: 'reminder_missed',
        actionUrl: '/reminders',
        entityRef: { type: 'reminder', id: reminderId, ownerId },
        dedupeKey: `${reminderId}_missed`,
      });
    }

    const accessSnap = await db
      .collection('patientAccess')
      .where('ownerId', '==', ownerId)
      .where('accessStatus', '==', 'active')
      .get();

    for (const docSnap of accessSnap.docs) {
      const conn = docSnap.data();
      const recipientId = conn.granteeId || conn.familyMemberId;
      if (!recipientId || recipientId === after.confirmedBy) continue;
      const perms = conn.permissions || {};
      if (!perms.receiveCareUpdates) continue;
      if (!perms.viewReminderStatuses && !perms.viewReminderHistory) continue;

      const label =
        after.status === 'taken'
          ? 'Taken'
          : after.status === 'skipped'
            ? 'Skipped'
            : 'Missed';

      await createAndPushNotification({
        recipientId,
        actorId: after.confirmedBy || 'system',
        title: `Care Update: Medicine ${label}`,
        message: `${conn.ownerName || 'A connected user'} had a scheduled medicine marked as ${label}.`,
        category: 'family',
        eventType: `family_medicine_${after.status}`,
        actionUrl: `/connected/${ownerId}`,
        entityRef: { type: 'reminder', id: reminderId, ownerId },
        dedupeKey: `${reminderId}_${after.status}`,
      });
    }
  }
);

/**
 * Firestore trigger: Permission-aware real-time notification + FCM push for new
 * private 1-to-1 messages (`conversations/{conversationId}/messages/{messageId}`).
 * Verifies active connection & `sendMessages` permission, respects recipient's
 * `notificationPreferences.messageNotifications`, and prevents duplicate alerts
 * using deterministic dedupeKey `msg_${messageId}`.
 */
export const onConversationMessageCreated = onDocumentCreated(
  'conversations/{conversationId}/messages/{messageId}',
  async (event) => {
    const msg = event.data?.data();
    if (!msg) return;

    const { conversationId, messageId } = event.params;
    const senderId = msg.senderId;
    const recipientId = msg.recipientId;
    if (!senderId || !recipientId || senderId === recipientId) return;

    const [abSnap, baSnap] = await Promise.all([
      db.collection('patientAccess').doc(`${senderId}_${recipientId}`).get(),
      db.collection('patientAccess').doc(`${recipientId}_${senderId}`).get(),
    ]);

    const hasMessagingPermission = [abSnap, baSnap].some(
      (s) => s.exists && s.data().accessStatus === 'active' && Boolean(s.data().permissions?.sendMessages)
    );
    if (!hasMessagingPermission) return;

    const senderName = msg.senderName || 'A connected user';
    const title =
      msg.messageType === 'location'
        ? `Location Shared by ${senderName}`
        : msg.messageType === 'medicine_reminder'
          ? `Medicine Reminder Message from ${senderName}`
          : msg.messageType === 'missed_reminder'
            ? `Missed Dose Check-in from ${senderName}`
            : `New Message from ${senderName}`;

    await createAndPushNotification({
      recipientId,
      actorId: senderId,
      title,
      message:
        msg.messageType === 'location'
          ? `${senderName} shared a location with you. Open Messages to view.`
          : `${senderName} sent you a private care message. Open Messages to read.`,
      category: 'message',
      eventType: 'new_message',
      actionUrl: `/messages?user=${senderId}`,
      entityRef: { type: 'message', id: messageId, conversationId, senderId },
      dedupeKey: `msg_${messageId}`,
    });
  }
);

/**
 * Helper: Recomputes server-managed daily & overall adherence summaries whenever
 * reminder records change so clients never forge analytics summaries.
 */
async function syncServerAdherenceSummary(userId, localDate) {
  if (!userId) return;
  const snap = await db
    .collection('medicineReminders')
    .where('userId', '==', userId)
    .limit(500)
    .get();

  const tally = (docs) => {
    let totalScheduled = 0;
    let eligibleCount = 0;
    let taken = 0;
    let skipped = 0;
    let missed = 0;
    for (const d of docs) {
      const r = d.data();
      if (r.status === 'cancelled' || r.status === 'invalid') continue;
      totalScheduled += 1;
      if (r.status === 'taken') {
        taken += 1;
        eligibleCount += 1;
      } else if (r.status === 'skipped') {
        skipped += 1;
        eligibleCount += 1;
      } else if (r.status === 'missed') {
        missed += 1;
        eligibleCount += 1;
      } else if (r.status === 'due') {
        eligibleCount += 1;
      }
    }
    return {
      totalScheduled,
      eligibleCount,
      taken,
      skipped,
      missed,
      completionPercent: eligibleCount > 0 ? Math.round((taken / eligibleCount) * 100) : null,
    };
  };

  const overall = tally(snap.docs);
  const batch = db.batch();
  batch.set(
    db.collection('analyticsSummaries').doc(`${userId}_overall`),
    {
      summaryId: `${userId}_overall`,
      userId,
      periodType: 'overall',
      stats: overall,
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  if (localDate) {
    const dailyDocs = snap.docs.filter((d) => d.data().localDate === localDate);
    batch.set(
      db.collection('adherenceSummaries').doc(`${userId}_daily_${localDate}`),
      {
        summaryId: `${userId}_daily_${localDate}`,
        userId,
        periodType: 'daily',
        localDate,
        stats: tally(dailyDocs),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }

  await batch.commit();
}

/**
 * Firestore trigger: Synchronizes server-managed adherence & analytics summaries
 * whenever a medicine reminder document changes.
 */
export const onReminderAnalyticsSync = onDocumentWritten(
  'medicineReminders/{reminderId}',
  async (event) => {
    const after = event.data?.after?.data() || event.data?.before?.data();
    if (!after?.userId) return;
    await syncServerAdherenceSummary(after.userId, after.localDate || null);
  }
);

/**
 * Firestore trigger: Dispatches deduplicated refill reminder notifications to
 * medicine owner and explicitly authorized connected users (`receiveCareUpdates` + `viewRefillInfo`)
 * when inventory reaches refill_soon, refill_required, or out_of_stock.
 */
export const onMedicineInventoryWritten = onDocumentWritten(
  'medicineInventory/{inventoryId}',
  async (event) => {
    const after = event.data?.after?.data();
    if (!after) return;
    if (!['refill_soon', 'refill_required', 'out_of_stock'].includes(after.refillStatus)) return;

    const ownerId = after.userId;
    const medicineId = after.medicineId || event.params.inventoryId;
    const medicineName = after.medicineName || 'Medicine';
    const cycle = String(after.lastRefillDate || 'initial').replace(/[^A-Za-z0-9_-]/g, '');
    const dedupeKey = `refill_${medicineId}_${cycle}_${after.refillStatus}`;
    const eventType =
      after.refillStatus === 'out_of_stock'
        ? 'refill_out_of_stock'
        : after.refillStatus === 'refill_required'
          ? 'refill_required'
          : 'refill_soon';

    await createAndPushNotification({
      recipientId: ownerId,
      actorId: after.updatedBy || 'system',
      title:
        after.refillStatus === 'out_of_stock'
          ? `Out of Stock: ${medicineName}`
          : after.refillStatus === 'refill_required'
            ? `Refill Required: ${medicineName}`
            : `Refill Soon: ${medicineName}`,
      message: `${after.availableQuantity} ${after.unit || 'units'} remaining${
        after.estimatedDaysRemaining !== null && after.estimatedDaysRemaining !== undefined
          ? ` (~${after.estimatedDaysRemaining} estimated days)`
          : ''
      }.`,
      category: 'refill',
      eventType,
      actionUrl: '/refills',
      entityRef: { type: 'inventory', id: medicineId, ownerId },
      dedupeKey,
    });

    const accessSnap = await db
      .collection('patientAccess')
      .where('ownerId', '==', ownerId)
      .where('accessStatus', '==', 'active')
      .get();

    for (const docSnap of accessSnap.docs) {
      const conn = docSnap.data();
      const recipientId = conn.granteeId || conn.familyMemberId;
      if (!recipientId) continue;
      const perms = conn.permissions || {};
      if (!perms.receiveCareUpdates || !perms.viewRefillInfo) continue;

      await createAndPushNotification({
        recipientId,
        actorId: after.updatedBy || 'system',
        title: 'Care Refill Alert',
        message: `${conn.ownerName || 'A connected user'} has a tracked medicine needing refill attention.`,
        category: 'refill',
        eventType: `family_${eventType}`,
        actionUrl: `/refills?ownerId=${ownerId}`,
        entityRef: { type: 'inventory', id: medicineId, ownerId },
        dedupeKey: `fam_${dedupeKey}`,
      });
    }
  }
);

/**
 * Firestore trigger: Dispatches privacy-safe Category 8 notifications when a medical
 * report finishes AI OCR processing or fails, notifying the owner and explicitly
 * authorized connected users (`viewMedicalReports` + `receiveCareUpdates`).
 */
export const onMedicalReportWritten = onDocumentWritten(
  'medicalReports/{reportId}',
  async (event) => {
    const before = event.data?.before?.data() || null;
    const after = event.data?.after?.data() || null;
    if (!after || !after.ownerId) return;

    const statusChanged = !before || before.processingStatus !== after.processingStatus;
    if (!statusChanged) return;
    if (!['completed', 'needs_verification', 'failed'].includes(after.processingStatus)) return;

    const reportId = after.reportId || event.params.reportId;
    const ownerId = after.ownerId;
    const dedupeKey = `medrep_${reportId}_${after.processingStatus}`;
    const eventType =
      after.processingStatus === 'failed'
        ? 'medical_report_failed'
        : 'medical_report_processed';

    await createAndPushNotification({
      recipientId: ownerId,
      actorId: after.uploadedBy || 'system',
      title:
        after.processingStatus === 'failed'
          ? 'Medical Report Processing Failed'
          : after.processingStatus === 'needs_verification'
            ? 'Medical Report Summary Ready (Verify)'
            : 'Medical Report AI Summary Ready',
      message:
        after.processingStatus === 'failed'
          ? `AI OCR could not complete for "${after.title || 'your report'}". Open Medical Reports to retry.`
          : `Structured summary is ready for "${after.title || 'your medical report'}".`,
      category: 'medicine_update',
      eventType,
      actionUrl: `/medical-reports?reportId=${reportId}`,
      entityRef: { type: 'medical_report', id: reportId, ownerId },
      dedupeKey,
    });

    if (after.processingStatus === 'failed') return;

    const accessSnap = await db
      .collection('patientAccess')
      .where('ownerId', '==', ownerId)
      .where('accessStatus', '==', 'active')
      .get();

    for (const docSnap of accessSnap.docs) {
      const conn = docSnap.data();
      const recipientId = conn.granteeId || conn.familyMemberId;
      if (!recipientId || recipientId === after.uploadedBy) continue;
      const perms = conn.permissions || {};
      if (!perms.receiveCareUpdates || !perms.viewMedicalReports) continue;

      await createAndPushNotification({
        recipientId,
        actorId: after.uploadedBy || 'system',
        title: 'Shared Medical Report Ready',
        message: `${conn.ownerName || 'A connected user'} has an updated medical report available to view.`,
        category: 'family',
        eventType: 'family_medical_report_processed',
        actionUrl: `/medical-reports?ownerId=${ownerId}&reportId=${reportId}`,
        entityRef: { type: 'medical_report', id: reportId, ownerId },
        dedupeKey: `fam_${dedupeKey}`,
      });
    }
  }
);

/**
 * Firestore trigger: Dispatches privacy-safe FCM incoming-call push notification
 * when a new call document is created in `calls/{callId}`.
 * Verifies active connection + `sendMessages` permission (never profile tags),
 * prevents duplicates via `fcmNotifiedAt`, ignores expired calls, and cleans invalid tokens.
 */
export const onCallCreatedNotify = onDocumentCreated('calls/{callId}', async (event) => {
  const callData = event.data?.data();
  if (!callData) return;

  const { callId } = event.params;
  const { callerId, receiverId, callType, status, fcmNotifiedAt } = callData;
  if (!callerId || !receiverId || callerId === receiverId) return;
  if (status !== 'ringing' || fcmNotifiedAt) return;

  const expiresAtMs = toMillisSafe(callData.expiresAt) || Number(callData.expiresAtMs || 0);
  if (expiresAtMs && Date.now() > expiresAtMs) return;

  const [abSnap, baSnap] = await Promise.all([
    db.collection('patientAccess').doc(`${callerId}_${receiverId}`).get(),
    db.collection('patientAccess').doc(`${receiverId}_${callerId}`).get(),
  ]);

  const authorized = [abSnap, baSnap].some(
    (s) => s.exists && s.data().accessStatus === 'active' && Boolean(s.data().permissions?.sendMessages)
  );
  if (!authorized) return;

  const nPrefs = await getNotificationPrefsForUser(receiverId);
  if (!nPrefs.messageNotifications) return;

  const [callerSnap, tokensSnap] = await Promise.all([
    db.collection('users').doc(callerId).get(),
    db
      .collection('notificationTokens')
      .where('userId', '==', receiverId)
      .where('active', '==', true)
      .get(),
  ]);

  const tokenDocs = tokensSnap.docs.filter(
    (d) => typeof d.data()?.token === 'string' && d.data().token.length >= 10
  );
  if (tokenDocs.length === 0) return;

  const callerName = callerSnap.exists
    ? callerSnap.data().fullName || 'Connected User'
    : callData.callerName || 'Connected User';
  const label = callType === 'video' ? 'Video Call' : 'Voice Call';
  const title = nPrefs.hideSensitivePushPreviews
    ? `Medi Reminder — Incoming ${label}`
    : `Incoming ${label} from ${callerName}`;
  const body = nPrefs.hideSensitivePushPreviews
    ? `A connected user is starting a ${label.toLowerCase()}. Open Medi Reminder to answer.`
    : `${callerName} is calling you on Medi Reminder. Open to answer or decline.`;
  const actionUrl = `/messages?user=${encodeURIComponent(callerId)}&callId=${encodeURIComponent(callId)}`;

  try {
    const response = await messaging.sendEachForMulticast({
      tokens: tokenDocs.map((d) => d.data().token),
      notification: { title, body },
      data: {
        type: 'incoming_call',
        callId,
        callType: callType === 'video' ? 'video' : 'voice',
        callerId,
        callerName: nPrefs.hideSensitivePushPreviews ? 'Connected User' : callerName,
        expiresAtMs: String(expiresAtMs || Date.now() + 45000),
        url: actionUrl,
      },
      webpush: {
        headers: { Urgency: 'high', TTL: '45' },
        fcmOptions: { link: actionUrl },
        notification: {
          title,
          body,
          tag: `call_${callId}`,
          renotify: true,
          requireInteraction: true,
        },
      },
    });

    const invalidCodes = new Set([
      'messaging/registration-token-not-registered',
      'messaging/invalid-registration-token',
    ]);
    const batch = db.batch();
    response.responses.forEach((res, idx) => {
      if (!res.success && invalidCodes.has(res.error?.code)) {
        batch.update(tokenDocs[idx].ref, { active: false, updatedAt: FieldValue.serverTimestamp() });
      }
    });
    batch.update(event.data.ref, {
      fcmNotifiedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    console.error('Failed sending incoming call FCM push:', err.message);
  }
});

/**
 * Cloud Scheduler (every 5 min): Marks expired ringing calls as `missed` and
 * cleans up temporary WebRTC SDP offers/answers and ICE candidate subcollections
 * while preserving clean Call History metadata (no audio/video recordings stored).
 */
export const cleanupExpiredCalls = onSchedule('every 5 minutes', async () => {
  const nowMs = Date.now();
  const ringingSnap = await db
    .collection('calls')
    .where('status', '==', 'ringing')
    .limit(100)
    .get();

  for (const callDoc of ringingSnap.docs) {
    const data = callDoc.data();
    const expiresAtMs = toMillisSafe(data.expiresAt) || Number(data.expiresAtMs || 0);
    if (!expiresAtMs || nowMs <= expiresAtMs) continue;

    const [offerSnap, answerSnap] = await Promise.all([
      callDoc.ref.collection('offerCandidates').limit(200).get(),
      callDoc.ref.collection('answerCandidates').limit(200).get(),
    ]);

    const batch = db.batch();
    offerSnap.forEach((d) => batch.delete(d.ref));
    answerSnap.forEach((d) => batch.delete(d.ref));
    batch.update(callDoc.ref, {
      status: 'missed',
      endedAt: FieldValue.serverTimestamp(),
      endedBy: 'system',
      offer: null,
      answer: null,
      signalingCleanedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    await batch.commit();
  }
});

/**
 * Cloud Scheduler (every 60 min): Marks expired pharmacist medicine share codes
 * and QR token pointers as `expired` and strips encrypted share blobs once expired.
 */
export const cleanupExpiredShareCodes = onSchedule('every 60 minutes', async () => {
  const nowTs = Timestamp.now();
  const expiredCodesSnap = await db
    .collection('medicineShareCodes')
    .where('status', '==', 'active')
    .where('expiresAt', '<=', nowTs)
    .limit(150)
    .get();

  if (expiredCodesSnap.empty) return;

  const batch = db.batch();
  for (const codeDoc of expiredCodesSnap.docs) {
    const data = codeDoc.data();
    batch.update(codeDoc.ref, {
      status: 'expired',
      encryptedShare: null,
      updatedAt: FieldValue.serverTimestamp(),
    });
    if (data.qrTokenHash) {
      batch.set(
        db.collection('medicineShareTokens').doc(data.qrTokenHash),
        {
          status: 'expired',
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    }
    if (data.listId) {
      batch.set(
        db.collection('pharmacistMedicineLists').doc(data.listId),
        {
          shareStatus: 'expired',
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    }
  }
  await batch.commit();
});
