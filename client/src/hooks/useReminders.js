import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { subscribeToPatientMedicines } from '../services/medicineService';
import { subscribeToPatientSchedules } from '../services/medicineScheduleService';
import {
  markReminderSkipped,
  markReminderTaken,
  saveReminderPreferences,
  snoozeReminder,
  subscribeToReminderPreferences,
  subscribeToUserReminders,
  syncUserRemindersFromSchedules,
} from '../services/reminderService';
import { getBrowserTimezone } from '../utils/medicineValidation';
import {
  categorizeRemindersForDashboard,
  computeEffectiveReminderStatus,
  getTodayLocalDate,
  sanitizeReminderPreferences,
} from '../utils/reminderEngine';
import { useAuth } from './useAuth';

/**
 * Real-time Medicine Reminder hook.
 * Works equally for the current user's own profile OR a connected user's profile
 * strictly according to granted permissions (`canSync`, `canRecord`).
 */
export function useReminders({
  targetUserId = null,
  canView = true,
  canSync = null,
  canRecord = null,
  selectedLocalDate = null,
} = {}) {
  const { firebaseUser } = useAuth();
  const userId = targetUserId || firebaseUser?.uid || null;
  const isOwner = Boolean(userId && firebaseUser?.uid && userId === firebaseUser.uid);

  const allowSync = canSync !== null ? Boolean(canSync) : isOwner;
  const allowRecord = canRecord !== null ? Boolean(canRecord) : isOwner;

  const [medicines, setMedicines] = useState([]);
  const [schedules, setSchedules] = useState([]);
  const [reminders, setReminders] = useState([]);
  const [preferences, setPreferences] = useState(() =>
    sanitizeReminderPreferences({}, getBrowserTimezone())
  );

  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [busyReminderIds, setBusyReminderIds] = useState(() => new Set());
  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  const loadedFlagsRef = useRef({ meds: false, sch: false, rem: false });
  const syncInFlightRef = useRef(false);

  // Live 15-second clock so due/overdue/missed states stay accurate even offline
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);

  // Exact local midnight (12:00 AM) rollover timer: resets daily view to the new day's
  // fresh Upcoming reminders automatically right after midnight without refreshing.
  const todayLocalDate = useMemo(
    () => getTodayLocalDate(preferences.timezone, nowMs),
    [preferences.timezone, nowMs]
  );

  useEffect(() => {
    const now = new Date();
    const nextMidnight = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + 1,
      0,
      0,
      2,
      0
    );
    const delayMs = Math.max(1500, nextMidnight.getTime() - now.getTime());
    const timer = setTimeout(() => {
      setNowMs(Date.now());
    }, Math.min(delayMs, 2147483000));
    return () => clearTimeout(timer);
  }, [todayLocalDate]);

  // Precision wake timer for the exact scheduled/snoozed instant of the next upcoming dose
  useEffect(() => {
    if (!reminders || reminders.length === 0) return undefined;
    const current = Date.now();
    let soonestMs = Infinity;

    for (const rem of reminders) {
      if (rem.status !== 'upcoming' && rem.status !== 'snoozed') continue;
      const targetMs =
        rem.status === 'snoozed' && rem.snoozedUntil
          ? typeof rem.snoozedUntil?.toMillis === 'function'
            ? rem.snoozedUntil.toMillis()
            : new Date(rem.snoozedUntil).getTime()
          : typeof rem.scheduledAt?.toMillis === 'function'
            ? rem.scheduledAt.toMillis()
            : new Date(rem.scheduledAt).getTime();

      if (Number.isFinite(targetMs) && targetMs > current && targetMs < soonestMs) {
        soonestMs = targetMs;
      }
    }

    if (!Number.isFinite(soonestMs)) return undefined;
    const waitMs = soonestMs - current + 500;
    // Only schedule direct timeout when within next 6 hours (interval handles longer spans)
    if (waitMs > 6 * 3600 * 1000) return undefined;

    const timer = setTimeout(() => {
      setNowMs(Date.now());
    }, Math.max(500, waitMs));
    return () => clearTimeout(timer);
  }, [reminders, nowMs]);

  // Track offline/online reconnection
  useEffect(() => {
    const onOnline = () => {
      setIsOffline(false);
      setNowMs(Date.now());
    };
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Subscribe live to medicines, schedules, reminders, and (for owner) reminderPreferences
  useEffect(() => {
    if (!userId || !canView) {
      setMedicines([]);
      setSchedules([]);
      setReminders([]);
      setLoading(false);
      return undefined;
    }

    setLoading(true);
    setError('');
    loadedFlagsRef.current = { meds: false, sch: false, rem: false };

    const checkDone = () => {
      const f = loadedFlagsRef.current;
      if (f.meds && f.sch && f.rem) setLoading(false);
    };

    const unsubMeds = subscribeToPatientMedicines(
      userId,
      (list) => {
        setMedicines(list);
        loadedFlagsRef.current.meds = true;
        checkDone();
      },
      (err) => {
        setError(err.message || 'Unable to load medicines for reminders.');
        loadedFlagsRef.current.meds = true;
        checkDone();
      }
    );

    const unsubSch = subscribeToPatientSchedules(
      userId,
      (list) => {
        setSchedules(list);
        loadedFlagsRef.current.sch = true;
        checkDone();
      },
      (err) => {
        setError(err.message || 'Unable to load medicine schedules.');
        loadedFlagsRef.current.sch = true;
        checkDone();
      }
    );

    const unsubRem = subscribeToUserReminders(
      userId,
      (list) => {
        setReminders(list);
        loadedFlagsRef.current.rem = true;
        checkDone();
      },
      (err) => {
        setError(err.message || 'Unable to load medicine reminders.');
        loadedFlagsRef.current.rem = true;
        checkDone();
      }
    );

    const unsubPrefs = isOwner
      ? subscribeToReminderPreferences(userId, setPreferences, () => {})
      : () => {};

    return () => {
      unsubMeds();
      unsubSch();
      unsubRem();
      unsubPrefs();
    };
  }, [userId, canView, isOwner]);

  const syncNow = useCallback(async () => {
    if (!userId || !allowSync || loading || syncInFlightRef.current || isOffline) return null;
    syncInFlightRef.current = true;
    setSyncing(true);
    try {
      return await syncUserRemindersFromSchedules({
        userId,
        medicines,
        schedules,
        existingReminders: reminders,
        preferences,
        actorUid: firebaseUser?.uid || null,
        nowMs: Date.now(),
        daysAhead: 2,
      });
    } catch (err) {
      // Do not clobber dashboard on transient network hiccup
      if (err?.code === 'permission-denied') {
        setError(
          'Missing permission to sync reminders. Please publish the latest firestore.rules in Firebase Console.'
        );
      }
      return null;
    } finally {
      syncInFlightRef.current = false;
      setSyncing(false);
    }
  }, [userId, allowSync, loading, isOffline, medicines, schedules, reminders, preferences, firebaseUser?.uid]);

  // Trigger idempotent sync automatically when schedules, medicines, clock, or online status change
  const scheduleSignature = useMemo(
    () =>
      schedules
        .map((s) => `${s.docId || s.scheduleId}:${s.status}:${(s.scheduledTimes || []).join(',')}:${s.startDate}:${s.endDate}:${s.frequency}:${(s.daysOfWeek || []).join(',')}:${s.timezone}`)
        .join('|'),
    [schedules]
  );

  const medicineSignature = useMemo(
    () =>
      medicines
        .map((m) => `${m.docId || m.medicineId}:${m.status}:${m.startDate}:${m.endDate}`)
        .join('|'),
    [medicines]
  );

  // Only trigger a Firestore transition sync on minute ticks when at least one
  // reminder's computed status actually differs from its stored Firestore status
  // (e.g. upcoming -> due or due -> missed). Live local alarms/clocks remain instant!
  const pendingStatusTransitionCount = useMemo(() => {
    let count = 0;
    for (const rem of reminders) {
      if (rem.status === 'taken' || rem.status === 'skipped' || rem.status === 'missed') {
        continue;
      }
      const effective = computeEffectiveReminderStatus(rem, {
        nowMs,
        missedWindowMinutes: preferences.missedWindowMinutes,
      });
      if (effective !== rem.status) count += 1;
    }
    return count;
  }, [reminders, nowMs, preferences.missedWindowMinutes]);

  useEffect(() => {
    if (!allowSync || loading || isOffline) return;
    if (schedules.length === 0 && reminders.length === 0) return;
    syncNow();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    allowSync,
    loading,
    isOffline,
    scheduleSignature,
    medicineSignature,
    preferences.timezone,
    preferences.missedWindowMinutes,
    todayLocalDate,
    pendingStatusTransitionCount,
  ]);

  const medicineMap = useMemo(() => {
    const map = {};
    for (const m of medicines) {
      map[m.docId || m.medicineId] = m;
      if (m.medicineId) map[m.medicineId] = m;
    }
    return map;
  }, [medicines]);

  const scheduleMap = useMemo(() => {
    const map = {};
    for (const s of schedules) {
      map[s.docId || s.scheduleId] = s;
      if (s.scheduleId) map[s.scheduleId] = s;
    }
    return map;
  }, [schedules]);

  const activeDate = selectedLocalDate || todayLocalDate;

  const categorized = useMemo(
    () =>
      categorizeRemindersForDashboard(reminders, {
        nowMs,
        dueGraceMinutes: 15,
        missedWindowMinutes: preferences.missedWindowMinutes,
        filterLocalDate: activeDate,
      }),
    [reminders, nowMs, preferences.missedWindowMinutes, activeDate]
  );

  const allDueForAlarm = useMemo(() => {
    const full = categorizeRemindersForDashboard(reminders, {
      nowMs,
      dueGraceMinutes: 15,
      missedWindowMinutes: preferences.missedWindowMinutes,
      filterLocalDate: null,
    });
    return [...full.dueNow, ...full.overdue.filter((r) => r.effectiveStatus === 'due')];
  }, [reminders, nowMs, preferences.missedWindowMinutes]);

  const runReminderMutation = useCallback(
    async (reminder, fn) => {
      if (!allowRecord) {
        throw new Error('You do not have Record Reminders permission for this account.');
      }
      const id = reminder.docId || reminder.reminderId;
      if (busyReminderIds.has(id)) return null;

      setBusyReminderIds((prev) => new Set(prev).add(id));
      try {
        return await fn();
      } finally {
        setBusyReminderIds((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
      }
    },
    [allowRecord, busyReminderIds]
  );

  const handleTaken = useCallback(
    (reminder) =>
      runReminderMutation(reminder, () =>
        markReminderTaken({ reminder, actorUid: firebaseUser.uid })
      ),
    [runReminderMutation, firebaseUser?.uid]
  );

  const handleSkipped = useCallback(
    (reminder, skipReason = '') =>
      runReminderMutation(reminder, () =>
        markReminderSkipped({ reminder, actorUid: firebaseUser.uid, skipReason })
      ),
    [runReminderMutation, firebaseUser?.uid]
  );

  const handleSnooze = useCallback(
    (reminder, snoozeMinutes = null) =>
      runReminderMutation(reminder, () =>
        snoozeReminder({
          reminder,
          actorUid: firebaseUser.uid,
          snoozeMinutes: snoozeMinutes || preferences.snoozeDurationMinutes,
          maxSnoozeAttempts: preferences.maxSnoozeAttempts,
        })
      ),
    [runReminderMutation, firebaseUser?.uid, preferences.snoozeDurationMinutes, preferences.maxSnoozeAttempts]
  );

  const updatePreferences = useCallback(
    async (nextPrefs) => {
      if (!isOwner) throw new Error('Only the account owner can update reminder preferences.');
      const saved = await saveReminderPreferences(userId, nextPrefs);
      setPreferences(saved);
      return saved;
    },
    [isOwner, userId]
  );

  return {
    userId,
    isOwner,
    allowRecord,
    medicines,
    schedules,
    reminders,
    medicineMap,
    scheduleMap,
    preferences,
    todayLocalDate,
    activeDate,
    nowMs,
    isOffline,
    loading,
    syncing,
    error,
    categorized,
    allDueForAlarm,
    busyReminderIds,
    syncNow,
    handleTaken,
    handleSkipped,
    handleSnooze,
    updatePreferences,
  };
}
