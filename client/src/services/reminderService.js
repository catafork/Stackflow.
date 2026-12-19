import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from '../firebase/firebaseConfig';
import { withTimeout } from '../utils/firestoreHelpers';
import { getBrowserTimezone } from '../utils/medicineValidation';
import {
  computeEffectiveReminderStatus,
  computeExpectedReminders,
  sanitizeReminderPreferences,
  TERMINAL_REMINDER_STATUSES,
  toMillisSafe,
} from '../utils/reminderEngine';
import { ensureFreshVerifiedToken } from './authService';
import { applyConfirmedDoseDeductionIfEnabled } from './inventoryService';
import {
  createNotificationRecord,
  notifyAuthorizedConnectedUsers,
} from './notificationService';

function generateEventId() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 6; i += 1) {
    suffix += chars[Math.floor(Math.random() * chars.length)];
  }
  return `EVT-${Date.now().toString(36).toUpperCase()}-${suffix}`;
}

export async function getReminderPreferences(userId) {
  if (!userId) return sanitizeReminderPreferences({}, getBrowserTimezone());
  const snap = await withTimeout(
    getDoc(doc(db, 'reminderPreferences', userId)),
    10000
  ).catch(() => null);
  return sanitizeReminderPreferences(snap?.exists() ? snap.data() : {}, getBrowserTimezone());
}

export function subscribeToReminderPreferences(userId, onData, onError) {
  if (!userId) return () => {};
  return onSnapshot(
    doc(db, 'reminderPreferences', userId),
    (snap) => {
      onData(sanitizeReminderPreferences(snap.exists() ? snap.data() : {}, getBrowserTimezone()));
    },
    (err) => onError?.(err)
  );
}

export async function saveReminderPreferences(userId, rawPrefs) {
  if (!userId) throw new Error('Sign in required to save reminder preferences.');
  await ensureFreshVerifiedToken(auth?.currentUser);
  const clean = sanitizeReminderPreferences(rawPrefs, getBrowserTimezone());
  await withTimeout(
    setDoc(
      doc(db, 'reminderPreferences', userId),
      {
        userId,
        ...clean,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    ),
    12000,
    'Saving reminder preferences timed out.'
  );
  return { userId, ...clean, updatedAt: new Date() };
}

export function subscribeToUserReminders(userId, onData, onError) {
  if (!userId) return () => {};
  const q = query(
    collection(db, 'medicineReminders'),
    where('userId', '==', userId),
    limit(500)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ docId: d.id, ...d.data() }))
        .sort((a, b) => toMillisSafe(a.scheduledAt) - toMillisSafe(b.scheduledAt));
      onData(list);
    },
    (err) => onError?.(err)
  );
}

export function subscribeToReminderEvents(userId, onData, onError) {
  if (!userId) return () => {};
  const q = query(
    collection(db, 'reminderEvents'),
    where('userId', '==', userId),
    limit(150)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => toMillisSafe(b.timestamp) - toMillisSafe(a.timestamp));
      onData(list);
    },
    (err) => onError?.(err)
  );
}

const syncInFlightByUser = new Map();

/**
 * Idempotently generates missing reminders for today + tomorrow from active schedules,
 * transitions status changes (upcoming -> due -> missed), and removes orphaned future
 * unconfirmed reminders when a schedule or medicine is edited/paused/discontinued.
 *
 * Uses a per-user in-flight lock so multiple mounted views (e.g. MedicineAlarmOverlay +
 * Dashboard/RemindersPage) never dispatch duplicate concurrent Firestore sync writes.
 */
export async function syncUserRemindersFromSchedules(params) {
  const userId = params?.userId;
  if (!userId) return { created: 0, updated: 0, cancelled: 0 };

  if (syncInFlightByUser.has(userId)) {
    return syncInFlightByUser.get(userId);
  }

  const job = executeSyncUserRemindersFromSchedules(params).finally(() => {
    syncInFlightByUser.delete(userId);
  });
  syncInFlightByUser.set(userId, job);
  return job;
}

async function executeSyncUserRemindersFromSchedules({
  userId,
  medicines = [],
  schedules = [],
  existingReminders = [],
  preferences = null,
  actorUid = null,
  nowMs = Date.now(),
  daysAhead = 1,
}) {
  if (!userId) return { generated: 0, updated: 0, cleaned: 0 };
  await ensureFreshVerifiedToken(auth?.currentUser);

  const prefs = sanitizeReminderPreferences(preferences || {}, getBrowserTimezone());
  const medicineMap = {};
  for (const med of medicines) {
    const id = med.docId || med.medicineId;
    if (id) medicineMap[id] = med;
    if (med.medicineId) medicineMap[med.medicineId] = med;
  }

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
  for (const rem of existingReminders) {
    existingById[rem.docId || rem.reminderId] = rem;
  }

  const expectedIds = new Set(expected.map((c) => c.reminderId));
  const batch = writeBatch(db);
  let generated = 0;
  let updated = 0;
  let cleaned = 0;
  const maxOps = 400;
  let opCount = 0;

  // 1. Create missing reminders idempotently
  for (const cand of expected) {
    if (existingById[cand.reminderId]) continue;
    if (opCount >= maxOps) break;

    batch.set(doc(db, 'medicineReminders', cand.reminderId), {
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
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    generated += 1;
    opCount += 1;
  }

  const newlyMissed = [];
  const newlyDue = [];

  // 2. Clean up orphaned future pending reminders & persist due/missed transitions
  for (const existing of existingReminders) {
    if (opCount >= maxOps) break;
    const remId = existing.docId || existing.reminderId;
    if (TERMINAL_REMINDER_STATUSES.has(existing.status)) continue;

    const med = medicineMap[existing.medicineId];
    const sch = schedules.find((s) => (s.docId || s.scheduleId) === existing.scheduleId);
    const scheduledAtMs = toMillisSafe(existing.scheduledAt);
    const isFuturePending =
      (existing.status === 'upcoming' || existing.status === 'snoozed') &&
      scheduledAtMs >= nowMs - 60000;

    if (
      isFuturePending &&
      (!med || med.status !== 'active' || !sch || sch.status !== 'active' || !expectedIds.has(remId))
    ) {
      batch.delete(doc(db, 'medicineReminders', remId));
      cleaned += 1;
      opCount += 1;
      continue;
    }

    const nextStatus = computeEffectiveReminderStatus(existing, {
      nowMs,
      missedWindowMinutes: prefs.missedWindowMinutes,
    });

    if (nextStatus !== existing.status) {
      const patch = {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      };
      if (nextStatus === 'missed') {
        patch.missedAt = serverTimestamp();
        newlyMissed.push({ ...existing, docId: remId, med });
      } else if (nextStatus === 'due') {
        newlyDue.push({ ...existing, docId: remId, med });
      }
      batch.update(doc(db, 'medicineReminders', remId), patch);
      opCount += 1;

      if (actorUid && (nextStatus === 'missed' || nextStatus === 'due')) {
        const eventId = generateEventId();
        batch.set(doc(db, 'reminderEvents', eventId), {
          eventId,
          reminderId: remId,
          userId: existing.userId,
          medicineId: existing.medicineId,
          scheduleId: existing.scheduleId,
          eventType: nextStatus === 'missed' ? 'missed' : 'due',
          actorId: actorUid,
          previousStatus: existing.status,
          newStatus: nextStatus,
          metadata: {},
          timestamp: serverTimestamp(),
        });
        opCount += 1;
      }
      updated += 1;
    }
  }

  if (opCount > 0) {
    await withTimeout(batch.commit(), 15000, 'Synchronizing reminders timed out.');
  }

  // Emit deduplicated in-app notifications for newly due & newly missed doses
  if (actorUid) {
    for (const item of newlyDue) {
      const medName = item.med?.medicineName || 'Scheduled Medicine';
      createNotificationRecord({
        recipientId: item.userId,
        actorId: actorUid,
        title: `Medicine Due: ${medName}`,
        message: `${item.med?.strength ? `${item.med.strength} · ` : ''}${
          item.med?.dosageInstructions || 'Time to take your scheduled dose.'
        } (${item.scheduledTime || ''})`,
        category: 'medicine',
        eventType: 'reminder_due',
        actionUrl: '/reminders',
        entityRef: { type: 'reminder', id: item.docId, medicineId: item.medicineId },
        dedupeKey: `due_${item.docId}_s${item.snoozeCount || 0}`,
      }).catch(() => {});
    }

    for (const item of newlyMissed) {
      const medName = item.med?.medicineName || 'Scheduled Medicine';
      createNotificationRecord({
        recipientId: item.userId,
        actorId: actorUid,
        title: `Missed Medicine: ${medName}`,
        message: `Your scheduled reminder at ${item.scheduledTime || ''} passed its confirmation window.`,
        category: 'medicine',
        eventType: 'reminder_missed',
        actionUrl: '/reminders',
        entityRef: { type: 'reminder', id: item.docId, medicineId: item.medicineId },
        dedupeKey: `${item.docId}_missed`,
      }).catch(() => {});

      notifyAuthorizedConnectedUsers({
        ownerId: item.userId,
        actorId: actorUid,
        title: 'Missed Medicine Alert',
        message: `A scheduled medicine (${item.scheduledTime || ''}) was missed.`,
        category: 'family',
        eventType: 'family_medicine_missed',
        actionUrl: `/connected/${item.userId}`,
        entityRef: { type: 'reminder', id: item.docId, ownerId: item.userId },
        requiredPermissions: ['viewReminderStatuses', 'viewReminderHistory'],
        dedupeSuffix: `${item.docId}_missed`,
      }).catch(() => {});
    }
  }

  return { generated, updated, cleaned };
}

/**
 * Removes unconfirmed future reminders for a discontinued/completed medicine or updated/paused schedule
 * while preserving all historical taken, skipped, and missed reminder records.
 */
export async function cleanupFutureUnconfirmedReminders({
  userId,
  medicineId = null,
  scheduleId = null,
}) {
  if (!userId) return 0;
  try {
    const snap = await withTimeout(
      getDocs(query(collection(db, 'medicineReminders'), where('userId', '==', userId), limit(250))),
      10000
    );
    const batch = writeBatch(db);
    let removed = 0;

    snap.forEach((docSnap) => {
      const rem = docSnap.data();
      if (medicineId && rem.medicineId !== medicineId) return;
      if (scheduleId && rem.scheduleId !== scheduleId) return;
      if (rem.status === 'taken' || rem.status === 'skipped' || rem.status === 'missed') return;
      batch.delete(docSnap.ref);
      removed += 1;
    });

    if (removed > 0) {
      await withTimeout(batch.commit(), 12000);
    }
    return removed;
  } catch {
    return 0;
  }
}

/**
 * Atomically marks a reminder as Taken using a Firestore transaction to prevent duplicate confirmations.
 */
export async function markReminderTaken({ reminder, actorUid, notes = '' }) {
  if (!reminder || !actorUid) throw new Error('Missing reminder or user information.');
  await ensureFreshVerifiedToken(auth?.currentUser);

  const reminderId = reminder.docId || reminder.reminderId;
  const reminderRef = doc(db, 'medicineReminders', reminderId);
  const cleanNotes = String(notes || '').trim().slice(0, 240);

  const saved = await withTimeout(
    runTransaction(db, async (tx) => {
      const snap = await tx.get(reminderRef);
      if (!snap.exists()) throw new Error('Reminder no longer exists.');
      const existing = snap.data();

      if (TERMINAL_REMINDER_STATUSES.has(existing.status)) {
        throw new Error(`This dose was already marked as ${existing.status}.`);
      }

      tx.update(reminderRef, {
        status: 'taken',
        takenAt: serverTimestamp(),
        confirmedBy: actorUid,
        notes: cleanNotes,
        snoozedUntil: null,
        updatedAt: serverTimestamp(),
      });

      const eventId = generateEventId();
      tx.set(doc(db, 'reminderEvents', eventId), {
        eventId,
        reminderId,
        userId: existing.userId,
        medicineId: existing.medicineId,
        scheduleId: existing.scheduleId,
        eventType: 'taken',
        actorId: actorUid,
        previousStatus: existing.status,
        newStatus: 'taken',
        metadata: cleanNotes ? { notes: cleanNotes } : {},
        timestamp: serverTimestamp(),
      });

      return {
        ...existing,
        docId: reminderId,
        status: 'taken',
        confirmedBy: actorUid,
        notes: cleanNotes,
        takenAt: new Date(),
      };
    }),
    12000,
    'Confirming medicine as Taken timed out. Please try again.'
  );

  notifyAuthorizedConnectedUsers({
    ownerId: saved.userId,
    actorId: actorUid,
    title: 'Medicine Taken',
    message: `A scheduled medicine (${saved.scheduledTime || 'today'}) was confirmed as Taken.`,
    category: 'family',
    eventType: 'family_medicine_taken',
    actionUrl: `/connected/${saved.userId}`,
    entityRef: { type: 'reminder', id: reminderId, ownerId: saved.userId },
    requiredPermissions: ['viewReminderStatuses', 'viewReminderHistory'],
    dedupeSuffix: `${reminderId}_taken`,
  }).catch(() => {});

  // Optional, configurable deduction strictly on confirmed Taken dose
  applyConfirmedDoseDeductionIfEnabled({
    medicineId: saved.medicineId,
    ownerId: saved.userId,
    actorUid,
    timezone: saved.timezone,
  }).catch(() => {});

  return saved;
}

/**
 * Atomically marks a reminder as Skipped using a Firestore transaction.
 */
export async function markReminderSkipped({ reminder, actorUid, skipReason = '' }) {
  if (!reminder || !actorUid) throw new Error('Missing reminder or user information.');
  await ensureFreshVerifiedToken(auth?.currentUser);

  const reminderId = reminder.docId || reminder.reminderId;
  const reminderRef = doc(db, 'medicineReminders', reminderId);
  const cleanReason = String(skipReason || '').trim().slice(0, 240);

  const saved = await withTimeout(
    runTransaction(db, async (tx) => {
      const snap = await tx.get(reminderRef);
      if (!snap.exists()) throw new Error('Reminder no longer exists.');
      const existing = snap.data();

      if (TERMINAL_REMINDER_STATUSES.has(existing.status)) {
        throw new Error(`This dose was already marked as ${existing.status}.`);
      }

      tx.update(reminderRef, {
        status: 'skipped',
        skippedAt: serverTimestamp(),
        confirmedBy: actorUid,
        skipReason: cleanReason,
        snoozedUntil: null,
        updatedAt: serverTimestamp(),
      });

      const eventId = generateEventId();
      tx.set(doc(db, 'reminderEvents', eventId), {
        eventId,
        reminderId,
        userId: existing.userId,
        medicineId: existing.medicineId,
        scheduleId: existing.scheduleId,
        eventType: 'skipped',
        actorId: actorUid,
        previousStatus: existing.status,
        newStatus: 'skipped',
        metadata: { skipReason: cleanReason },
        timestamp: serverTimestamp(),
      });

      return {
        ...existing,
        docId: reminderId,
        status: 'skipped',
        confirmedBy: actorUid,
        skipReason: cleanReason,
        skippedAt: new Date(),
      };
    }),
    12000,
    'Recording medicine as Skipped timed out. Please try again.'
  );

  notifyAuthorizedConnectedUsers({
    ownerId: saved.userId,
    actorId: actorUid,
    title: 'Medicine Skipped',
    message: `A scheduled medicine (${saved.scheduledTime || 'today'}) was marked as Skipped.`,
    category: 'family',
    eventType: 'family_medicine_skipped',
    actionUrl: `/connected/${saved.userId}`,
    entityRef: { type: 'reminder', id: reminderId, ownerId: saved.userId },
    requiredPermissions: ['viewReminderStatuses', 'viewReminderHistory'],
    dedupeSuffix: `${reminderId}_skipped`,
  }).catch(() => {});

  return saved;
}

/**
 * Atomically snoozes only this single reminder instance while leaving the parent
 * medicine and schedule completely untouched.
 */
export async function snoozeReminder({
  reminder,
  actorUid,
  snoozeMinutes = 10,
  maxSnoozeAttempts = 3,
}) {
  if (!reminder || !actorUid) throw new Error('Missing reminder or user information.');
  await ensureFreshVerifiedToken(auth?.currentUser);

  const reminderId = reminder.docId || reminder.reminderId;
  const reminderRef = doc(db, 'medicineReminders', reminderId);
  const mins = Math.min(Math.max(Math.round(Number(snoozeMinutes) || 10), 1), 60);

  return withTimeout(
    runTransaction(db, async (tx) => {
      const snap = await tx.get(reminderRef);
      if (!snap.exists()) throw new Error('Reminder no longer exists.');
      const existing = snap.data();

      if (TERMINAL_REMINDER_STATUSES.has(existing.status)) {
        throw new Error(`This dose was already marked as ${existing.status}.`);
      }

      const currentCount = Number(existing.snoozeCount || 0);
      if (currentCount >= maxSnoozeAttempts) {
        throw new Error(
          `Maximum snooze limit (${maxSnoozeAttempts}) reached for this dose. Please mark it Taken or Skipped.`
        );
      }

      const snoozedUntilMs = Date.now() + mins * 60000;
      const snoozedUntilTs = Timestamp.fromMillis(snoozedUntilMs);

      tx.update(reminderRef, {
        status: 'snoozed',
        snoozedUntil: snoozedUntilTs,
        snoozeCount: currentCount + 1,
        notificationStatus: 'pending',
        notificationAttempts: 0,
        nextRetryAt: null,
        updatedAt: serverTimestamp(),
      });

      const eventId = generateEventId();
      tx.set(doc(db, 'reminderEvents', eventId), {
        eventId,
        reminderId,
        userId: existing.userId,
        medicineId: existing.medicineId,
        scheduleId: existing.scheduleId,
        eventType: 'snoozed',
        actorId: actorUid,
        previousStatus: existing.status,
        newStatus: 'snoozed',
        metadata: {
          snoozeMinutes: mins,
          snoozeCount: currentCount + 1,
          snoozedUntilIso: new Date(snoozedUntilMs).toISOString(),
        },
        timestamp: serverTimestamp(),
      });

      return {
        ...existing,
        docId: reminderId,
        status: 'snoozed',
        snoozedUntil: new Date(snoozedUntilMs),
        snoozeCount: currentCount + 1,
      };
    }),
    12000,
    'Snoozing reminder timed out. Please try again.'
  );
}
