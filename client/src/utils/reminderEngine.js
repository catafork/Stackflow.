import { DEFAULT_ALARM_VOICE_ID, VALID_ALARM_VOICE_IDS } from './alarmAudio';
import { getBrowserTimezone } from './medicineValidation';

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const REMINDER_STATUSES = ['upcoming', 'due', 'snoozed', 'taken', 'skipped', 'missed'];
export const TERMINAL_REMINDER_STATUSES = new Set(['taken', 'skipped']);

export const SOUND_TONE_OPTIONS = [
  { value: 'gentle_chime', label: 'Gentle Chime (Recommended)' },
  { value: 'clear_bell', label: 'Clear Bell' },
  { value: 'soft_pulse', label: 'Soft Pulse' },
  { value: 'silent', label: 'Silent (Visual Only)' },
];

export const SNOOZE_DURATION_OPTIONS = [5, 10, 15, 20, 30];
export const MISSED_WINDOW_OPTIONS = [
  { value: 15, label: '15 minutes after scheduled time' },
  { value: 30, label: '30 minutes after scheduled time' },
  { value: 60, label: '60 minutes (1 hour) — Recommended' },
  { value: 90, label: '90 minutes' },
  { value: 120, label: '120 minutes (2 hours)' },
  { value: 180, label: '180 minutes (3 hours)' },
];

export const DEFAULT_REMINDER_PREFERENCES = {
  notificationsEnabled: true,
  webPushEnabled: false,
  soundEnabled: true,
  voiceAlarmEnabled: true,
  alarmVoice: DEFAULT_ALARM_VOICE_ID,
  soundTone: 'gentle_chime',
  soundVolume: 80,
  vibrationEnabled: true,
  snoozeDurationMinutes: 10,
  maxSnoozeAttempts: 3,
  missedWindowMinutes: 60,
  timezone: 'UTC',
  notifyOnDue: true,
  notifyOnSnoozeEnd: true,
  notifyOnMissed: true,
};

const WEEKDAY_SHORT_MAP = {
  sun: 'Sun',
  sunday: 'Sun',
  mon: 'Mon',
  monday: 'Mon',
  tue: 'Tue',
  tues: 'Tue',
  tuesday: 'Tue',
  wed: 'Wed',
  wednesday: 'Wed',
  thu: 'Thu',
  thur: 'Thu',
  thurs: 'Thu',
  thursday: 'Thu',
  fri: 'Fri',
  friday: 'Fri',
  sat: 'Sat',
  saturday: 'Sat',
};

const WEEKDAY_BY_UTCDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function isValidTimeZone(tz) {
  if (!tz || typeof tz !== 'string') return false;
  try {
    Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function resolveTimeZone(tz, fallback = null) {
  if (isValidTimeZone(tz)) return tz;
  const fb = fallback || getBrowserTimezone();
  if (isValidTimeZone(fb)) return fb;
  return 'UTC';
}

export function toMillisSafe(ts) {
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts.toDate === 'function') return ts.toDate().getTime();
  if (ts instanceof Date) return ts.getTime();
  if (typeof ts === 'object' && typeof ts._seconds === 'number') {
    return ts._seconds * 1000 + Math.floor((ts._nanoseconds || 0) / 1e6);
  }
  const parsed = Date.parse(ts);
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function getLocalDateParts(dateInput, timeZone = 'UTC') {
  const tz = resolveTimeZone(timeZone);
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = {};
  for (const p of dtf.formatToParts(date)) {
    if (p.type !== 'literal') parts[p.type] = p.value;
  }
  const hour = Number(parts.hour === '24' ? '0' : parts.hour);
  const minute = Number(parts.minute);
  const second = Number(parts.second);

  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour,
    minute,
    second,
    weekday: parts.weekday,
    localDate: `${parts.year}-${parts.month}-${parts.day}`,
    timeHHMM: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
  };
}

export function getTodayLocalDate(timeZone = null, nowMs = Date.now()) {
  return getLocalDateParts(new Date(nowMs), resolveTimeZone(timeZone)).localDate;
}

export const getTodayIsoInTimezone = getTodayLocalDate;

/**
 * Converts a local calendar date ('YYYY-MM-DD') and 24-hour time ('HH:MM') in an IANA
 * timezone into the exact UTC Date (handles DST and fractional offsets like Asia/Kathmandu).
 */
export function localDateTimeToUtcDate(localDate, timeHHMM, timeZone = 'UTC') {
  if (!DATE_RE.test(localDate) || !TIME_RE.test(timeHHMM)) {
    throw new Error(`Invalid localDate (${localDate}) or timeHHMM (${timeHHMM})`);
  }
  const tz = resolveTimeZone(timeZone);
  const [year, month, day] = localDate.split('-').map(Number);
  const [hour, minute] = timeHHMM.split(':').map(Number);
  const targetAsUtc = Date.UTC(year, month - 1, day, hour, minute, 0, 0);

  let utcMs = targetAsUtc;
  for (let i = 0; i < 2; i += 1) {
    const p = getLocalDateParts(new Date(utcMs), tz);
    const renderedAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second, 0);
    const offsetMs = renderedAsUtc - utcMs;
    utcMs = targetAsUtc - offsetMs;
  }

  return new Date(utcMs);
}

export function addDaysToIsoDate(localDate, deltaDays) {
  const [y, m, d] = localDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function diffCalendarDays(startIso, targetIso) {
  const [sy, sm, sd] = startIso.split('-').map(Number);
  const [ty, tm, td] = targetIso.split('-').map(Number);
  const startUtc = Date.UTC(sy, sm - 1, sd);
  const targetUtc = Date.UTC(ty, tm - 1, td);
  return Math.round((targetUtc - startUtc) / 86400000);
}

export function getWeekdayForIsoDate(localDate) {
  const [y, m, d] = localDate.split('-').map(Number);
  return WEEKDAY_BY_UTCDAY[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

export function buildReminderId(scheduleId, localDate, timeHHMM) {
  return `${scheduleId}_${localDate}_${timeHHMM.replace(':', '')}`;
}

function extractCustomWeekdays(customText = '') {
  const tokens = String(customText)
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean);
  const days = new Set();
  for (const tok of tokens) {
    if (WEEKDAY_SHORT_MAP[tok]) days.add(WEEKDAY_SHORT_MAP[tok]);
  }
  return [...days];
}

/**
 * Evaluates whether an active medicine schedule applies on `localDate` ('YYYY-MM-DD').
 */
export function doesScheduleMatchDate(schedule, medicine, localDate) {
  if (!schedule || !medicine || !DATE_RE.test(localDate)) return false;
  if (medicine.status !== 'active') return false;
  if (schedule.status !== 'active') return false;

  const startDates = [medicine.startDate, schedule.startDate].filter((d) => d && DATE_RE.test(d));
  const endDates = [medicine.endDate, schedule.endDate].filter((d) => d && DATE_RE.test(d));

  const effectiveStart = startDates.length > 0 ? startDates.sort().at(-1) : '';
  const effectiveEnd = endDates.length > 0 ? endDates.sort()[0] : '';

  if (effectiveStart && localDate < effectiveStart) return false;
  if (effectiveEnd && localDate > effectiveEnd) return false;

  const weekday = getWeekdayForIsoDate(localDate);
  const frequency = String(schedule.frequency || medicine.frequency || '').trim();
  const daysOfWeek = Array.isArray(schedule.daysOfWeek) ? schedule.daysOfWeek : [];

  if (frequency === 'Specific days') {
    return daysOfWeek.length > 0 && daysOfWeek.includes(weekday);
  }

  if (frequency === 'Weekly') {
    if (daysOfWeek.length > 0) return daysOfWeek.includes(weekday);
    const anchor = schedule.startDate || medicine.startDate || localDate;
    return getWeekdayForIsoDate(anchor) === weekday;
  }

  if (frequency === 'Custom') {
    if (daysOfWeek.length > 0) return daysOfWeek.includes(weekday);
    const customDesc = String(schedule.customFrequency || medicine.customFrequency || '').trim();
    const anchor = effectiveStart || localDate;

    if (/every\s+other|alternate/i.test(customDesc)) {
      const diff = diffCalendarDays(anchor, localDate);
      return diff >= 0 && diff % 2 === 0;
    }

    const everyNDays = customDesc.match(/every\s+(\d+)\s+days?/i);
    if (everyNDays) {
      const interval = Math.max(1, Number(everyNDays[1]));
      const diff = diffCalendarDays(anchor, localDate);
      return diff >= 0 && diff % interval === 0;
    }

    const parsedWeekdays = extractCustomWeekdays(customDesc);
    if (parsedWeekdays.length > 0) {
      return parsedWeekdays.includes(weekday);
    }

    return true;
  }

  return true;
}

/**
 * Generates deterministic, duplicate-free reminder candidates from existing active schedules.
 */
export function computeExpectedReminders({
  schedules = [],
  medicineMap = {},
  defaultTimezone = null,
  missedWindowMinutes = 60,
  nowMs = Date.now(),
  daysBack = 0,
  daysAhead = 1,
}) {
  const seen = new Set();
  const candidates = [];
  const fallbackTz = resolveTimeZone(defaultTimezone);

  for (const schedule of schedules) {
    const scheduleId = schedule.scheduleId || schedule.docId || schedule.id;
    const medicine = medicineMap[schedule.medicineId];
    if (!scheduleId || !medicine) continue;
    if (medicine.status !== 'active' || schedule.status !== 'active') continue;

    const tz = resolveTimeZone(schedule.timezone, fallbackTz);
    const todayLocal = getLocalDateParts(new Date(nowMs), tz).localDate;
    const times = [...new Set((schedule.scheduledTimes || []).filter((t) => TIME_RE.test(t)))].sort();

    for (let offset = -daysBack; offset <= daysAhead; offset += 1) {
      const localDate = addDaysToIsoDate(todayLocal, offset);
      if (!doesScheduleMatchDate(schedule, medicine, localDate)) continue;

      for (const timeHHMM of times) {
        const reminderId = buildReminderId(scheduleId, localDate, timeHHMM);
        if (seen.has(reminderId)) continue;
        seen.add(reminderId);

        const scheduledAtDate = localDateTimeToUtcDate(localDate, timeHHMM, tz);
        const scheduledAtMs = scheduledAtDate.getTime();
        const missedCutoffMs = scheduledAtMs + missedWindowMinutes * 60000;

        let initialStatus = 'upcoming';
        if (nowMs >= missedCutoffMs) {
          initialStatus = 'missed';
        } else if (nowMs >= scheduledAtMs) {
          initialStatus = 'due';
        }

        candidates.push({
          reminderId,
          userId: schedule.patientId || medicine.patientId,
          medicineId: schedule.medicineId,
          scheduleId,
          localDate,
          scheduledTime: timeHHMM,
          scheduledAtDate,
          scheduledAtMs,
          timezone: tz,
          initialStatus,
        });
      }
    }
  }

  return candidates.sort((a, b) => a.scheduledAtMs - b.scheduledAtMs);
}

/**
 * Evaluates live status without ever auto-marking Taken or Skipped.
 */
export function computeEffectiveReminderStatus(
  reminder,
  { nowMs = Date.now(), missedWindowMinutes = 60 } = {}
) {
  if (!reminder) return 'upcoming';
  const current = reminder.status || 'upcoming';

  if (current === 'taken' || current === 'skipped' || current === 'missed') {
    return current;
  }

  const scheduledAtMs = toMillisSafe(reminder.scheduledAt);
  const snoozedUntilMs = toMillisSafe(reminder.snoozedUntil);

  if (current === 'snoozed' && snoozedUntilMs > 0) {
    if (nowMs < snoozedUntilMs) {
      return 'snoozed';
    }
    const missedCutoff = Math.max(scheduledAtMs, snoozedUntilMs) + missedWindowMinutes * 60000;
    return nowMs >= missedCutoff ? 'missed' : 'due';
  }

  if (scheduledAtMs > 0) {
    if (nowMs < scheduledAtMs) return 'upcoming';
    if (nowMs >= scheduledAtMs + missedWindowMinutes * 60000) return 'missed';
    return 'due';
  }

  return current;
}

/**
 * Organizes reminders into Overdue, Due Now, Upcoming, and Completed + dashboard stats.
 */
export function categorizeRemindersForDashboard(
  reminders = [],
  {
    nowMs = Date.now(),
    dueGraceMinutes = 15,
    missedWindowMinutes = 60,
    filterLocalDate = null,
  } = {}
) {
  const overdue = [];
  const dueNow = [];
  const upcoming = [];
  const completed = [];

  const scoped = filterLocalDate
    ? reminders.filter((r) => r.localDate === filterLocalDate)
    : reminders;

  const sorted = [...scoped].sort(
    (a, b) => toMillisSafe(a.scheduledAt) - toMillisSafe(b.scheduledAt)
  );

  let taken = 0;
  let skipped = 0;
  let missed = 0;
  let remaining = 0;

  for (const rem of sorted) {
    const effectiveStatus = computeEffectiveReminderStatus(rem, {
      nowMs,
      missedWindowMinutes,
    });
    const scheduledAtMs = toMillisSafe(rem.scheduledAt);
    const snoozedUntilMs = toMillisSafe(rem.snoozedUntil);
    const triggerMs =
      rem.status === 'snoozed' && snoozedUntilMs > 0 ? snoozedUntilMs : scheduledAtMs;
    const enriched = { ...rem, effectiveStatus, effectiveTriggerMs: triggerMs };

    if (effectiveStatus === 'taken') {
      taken += 1;
      completed.push(enriched);
    } else if (effectiveStatus === 'skipped') {
      skipped += 1;
      completed.push(enriched);
    } else if (effectiveStatus === 'missed') {
      missed += 1;
      overdue.push(enriched);
    } else if (effectiveStatus === 'due') {
      remaining += 1;
      if (nowMs - triggerMs > dueGraceMinutes * 60000) {
        overdue.push(enriched);
      } else {
        dueNow.push(enriched);
      }
    } else {
      // upcoming or snoozed (waiting for snooze time)
      remaining += 1;
      upcoming.push(enriched);
    }
  }

  // Sort completed newest-confirmed first
  completed.sort((a, b) => {
    const aMs = Math.max(toMillisSafe(a.takenAt), toMillisSafe(a.skippedAt), toMillisSafe(a.scheduledAt));
    const bMs = Math.max(toMillisSafe(b.takenAt), toMillisSafe(b.skippedAt), toMillisSafe(b.scheduledAt));
    return bMs - aMs;
  });

  // Next upcoming medicine (either next due/snoozed or earliest future upcoming)
  const nextUpcoming =
    dueNow[0] ||
    upcoming.sort((a, b) => a.effectiveTriggerMs - b.effectiveTriggerMs)[0] ||
    null;

  return {
    overdue,
    dueNow,
    upcoming,
    completed,
    stats: {
      total: sorted.length,
      taken,
      skipped,
      missed,
      remaining,
      dueCount: dueNow.length + overdue.filter((r) => r.effectiveStatus === 'due').length,
      overdueCount: overdue.length,
    },
    nextUpcoming,
  };
}

export function sanitizeReminderPreferences(raw = {}, fallbackTimezone = null) {
  const validTones = new Set(SOUND_TONE_OPTIONS.map((o) => o.value));
  const snoozeDuration = Number(raw?.snoozeDurationMinutes);
  const maxSnooze = Number(raw?.maxSnoozeAttempts);
  const missedWindow = Number(raw?.missedWindowMinutes);
  const volume = Number(raw?.soundVolume);

  return {
    notificationsEnabled:
      raw?.notificationsEnabled !== undefined
        ? Boolean(raw.notificationsEnabled)
        : DEFAULT_REMINDER_PREFERENCES.notificationsEnabled,
    webPushEnabled: Boolean(raw?.webPushEnabled),
    soundEnabled:
      raw?.soundEnabled !== undefined
        ? Boolean(raw.soundEnabled)
        : DEFAULT_REMINDER_PREFERENCES.soundEnabled,
    voiceAlarmEnabled:
      raw?.voiceAlarmEnabled !== undefined
        ? Boolean(raw.voiceAlarmEnabled)
        : DEFAULT_REMINDER_PREFERENCES.voiceAlarmEnabled,
    alarmVoice: VALID_ALARM_VOICE_IDS.includes(raw?.alarmVoice)
      ? raw.alarmVoice
      : DEFAULT_REMINDER_PREFERENCES.alarmVoice,
    soundTone: validTones.has(raw?.soundTone)
      ? raw.soundTone
      : DEFAULT_REMINDER_PREFERENCES.soundTone,
    soundVolume:
      Number.isFinite(volume) && volume >= 0 && volume <= 100
        ? Math.round(volume)
        : DEFAULT_REMINDER_PREFERENCES.soundVolume,
    vibrationEnabled:
      raw?.vibrationEnabled !== undefined
        ? Boolean(raw.vibrationEnabled)
        : DEFAULT_REMINDER_PREFERENCES.vibrationEnabled,
    snoozeDurationMinutes:
      Number.isFinite(snoozeDuration) && snoozeDuration >= 1 && snoozeDuration <= 60
        ? Math.round(snoozeDuration)
        : DEFAULT_REMINDER_PREFERENCES.snoozeDurationMinutes,
    maxSnoozeAttempts:
      Number.isFinite(maxSnooze) && maxSnooze >= 0 && maxSnooze <= 10
        ? Math.round(maxSnooze)
        : DEFAULT_REMINDER_PREFERENCES.maxSnoozeAttempts,
    missedWindowMinutes:
      Number.isFinite(missedWindow) && missedWindow >= 5 && missedWindow <= 360
        ? Math.round(missedWindow)
        : DEFAULT_REMINDER_PREFERENCES.missedWindowMinutes,
    timezone: resolveTimeZone(raw?.timezone, fallbackTimezone),
    notifyOnDue:
      raw?.notifyOnDue !== undefined
        ? Boolean(raw.notifyOnDue)
        : DEFAULT_REMINDER_PREFERENCES.notifyOnDue,
    notifyOnSnoozeEnd:
      raw?.notifyOnSnoozeEnd !== undefined
        ? Boolean(raw.notifyOnSnoozeEnd)
        : DEFAULT_REMINDER_PREFERENCES.notifyOnSnoozeEnd,
    notifyOnMissed:
      raw?.notifyOnMissed !== undefined
        ? Boolean(raw.notifyOnMissed)
        : DEFAULT_REMINDER_PREFERENCES.notifyOnMissed,
  };
}

export function formatReminderClockTime(timestampMs, timeZone = null) {
  if (!timestampMs) return '—';
  const tz = resolveTimeZone(timeZone);
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(timestampMs));
  } catch {
    return new Date(timestampMs).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
}

export function formatCountdownLabel(targetMs, nowMs = Date.now()) {
  if (!targetMs) return '';
  const diffMin = Math.round((targetMs - nowMs) / 60000);
  if (diffMin === 0) return 'Due right now';
  if (diffMin > 0) {
    if (diffMin < 60) return `In ${diffMin} min`;
    const hrs = Math.floor(diffMin / 60);
    const rem = diffMin % 60;
    return rem > 0 ? `In ${hrs}h ${rem}m` : `In ${hrs}h`;
  }
  const past = Math.abs(diffMin);
  if (past < 60) return `${past} min overdue`;
  const hrs = Math.floor(past / 60);
  const rem = past % 60;
  return rem > 0 ? `${hrs}h ${rem}m overdue` : `${hrs}h overdue`;
}
