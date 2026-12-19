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

  // Live 30-second clock so due/overdue/missed states update automatically even offline
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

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
        daysAhead: 1,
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

  // Minute bucket so periodic status transitions (upcoming -> due -> missed) persist to Firestore
  const minuteBucket = Math.floor(nowMs / 60000);

  useEffect(() => {
    if (!allowSync || loading || isOffline) return;
    if (schedules.length === 0 && reminders.length === 0) return;
    syncNow();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowSync, loading, isOffline, scheduleSignature, medicineSignature, preferences.timezone, preferences.missedWindowMinutes, minuteBucket]);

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

  const todayLocalDate = useMemo(
    () => getTodayLocalDate(preferences.timezone, nowMs),
    [preferences.timezone, nowMs]
  );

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
