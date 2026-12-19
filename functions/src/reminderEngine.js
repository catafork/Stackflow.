const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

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

export function resolveTimeZone(tz, fallback = 'UTC') {
  if (isValidTimeZone(tz)) return tz;
  if (isValidTimeZone(fallback)) return fallback;
  return 'UTC';
}

export function toMillisSafe(ts) {
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts.toDate === 'function') return ts.toDate().getTime();
  if (ts instanceof Date) return ts.getTime();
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
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour,
    minute: Number(parts.minute),
    second: Number(parts.second),
    weekday: parts.weekday,
    localDate: `${parts.year}-${parts.month}-${parts.day}`,
  };
}

export function localDateTimeToUtcDate(localDate, timeHHMM, timeZone = 'UTC') {
  const tz = resolveTimeZone(timeZone);
  const [year, month, day] = localDate.split('-').map(Number);
  const [hour, minute] = timeHHMM.split(':').map(Number);
  const targetAsUtc = Date.UTC(year, month - 1, day, hour, minute, 0, 0);

  let utcMs = targetAsUtc;
  for (let i = 0; i < 2; i += 1) {
    const p = getLocalDateParts(new Date(utcMs), tz);
    const renderedAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second, 0);
    utcMs = targetAsUtc - (renderedAsUtc - utcMs);
  }
  return new Date(utcMs);
}

export function addDaysToIsoDate(localDate, deltaDays) {
  const [y, m, d] = localDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate()
  ).padStart(2, '0')}`;
}

export function diffCalendarDays(startIso, targetIso) {
  const [sy, sm, sd] = startIso.split('-').map(Number);
  const [ty, tm, td] = targetIso.split('-').map(Number);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(sy, sm - 1, sd)) / 86400000);
}

export function getWeekdayForIsoDate(localDate) {
  const [y, m, d] = localDate.split('-').map(Number);
  return WEEKDAY_BY_UTCDAY[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

export function buildReminderId(scheduleId, localDate, timeHHMM) {
  return `${scheduleId}_${localDate}_${timeHHMM.replace(':', '')}`;
}

export function doesScheduleMatchDate(schedule, medicine, localDate) {
  if (!schedule || !medicine || !DATE_RE.test(localDate)) return false;
  if (medicine.status !== 'active' || schedule.status !== 'active') return false;

  const starts = [medicine.startDate, schedule.startDate].filter((d) => d && DATE_RE.test(d));
  const ends = [medicine.endDate, schedule.endDate].filter((d) => d && DATE_RE.test(d));
  const effectiveStart = starts.length > 0 ? starts.sort().at(-1) : '';
  const effectiveEnd = ends.length > 0 ? ends.sort()[0] : '';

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
    return getWeekdayForIsoDate(schedule.startDate || medicine.startDate || localDate) === weekday;
  }
  if (frequency === 'Custom') {
    if (daysOfWeek.length > 0) return daysOfWeek.includes(weekday);
    const customDesc = String(schedule.customFrequency || medicine.customFrequency || '').trim();
    const anchor = effectiveStart || localDate;
    if (/every\s+other|alternate/i.test(customDesc)) {
      const diff = diffCalendarDays(anchor, localDate);
      return diff >= 0 && diff % 2 === 0;
    }
    const everyN = customDesc.match(/every\s+(\d+)\s+days?/i);
    if (everyN) {
      const n = Math.max(1, Number(everyN[1]));
      const diff = diffCalendarDays(anchor, localDate);
      return diff >= 0 && diff % n === 0;
    }
    const tokens = customDesc.toLowerCase().split(/[^a-z]+/).filter(Boolean);
    const matchedDays = [...new Set(tokens.map((t) => WEEKDAY_SHORT_MAP[t]).filter(Boolean))];
    if (matchedDays.length > 0) return matchedDays.includes(weekday);
    return true;
  }
  return true;
}

export function computeExpectedReminders({
  schedules = [],
  medicineMap = {},
  defaultTimezone = 'UTC',
  missedWindowMinutes = 60,
  nowMs = Date.now(),
  daysAhead = 1,
}) {
  const seen = new Set();
  const list = [];

  for (const schedule of schedules) {
    const scheduleId = schedule.scheduleId || schedule.id;
    const medicine = medicineMap[schedule.medicineId];
    if (!scheduleId || !medicine) continue;
    if (medicine.status !== 'active' || schedule.status !== 'active') continue;

    const tz = resolveTimeZone(schedule.timezone, defaultTimezone);
    const todayLocal = getLocalDateParts(new Date(nowMs), tz).localDate;
    const times = [...new Set((schedule.scheduledTimes || []).filter((t) => TIME_RE.test(t)))].sort();

    for (let offset = 0; offset <= daysAhead; offset += 1) {
      const localDate = addDaysToIsoDate(todayLocal, offset);
      if (!doesScheduleMatchDate(schedule, medicine, localDate)) continue;

      for (const timeHHMM of times) {
        const reminderId = buildReminderId(scheduleId, localDate, timeHHMM);
        if (seen.has(reminderId)) continue;
        seen.add(reminderId);

        const scheduledAtDate = localDateTimeToUtcDate(localDate, timeHHMM, tz);
        const scheduledAtMs = scheduledAtDate.getTime();
        const initialStatus =
          nowMs >= scheduledAtMs + missedWindowMinutes * 60000
            ? 'missed'
            : nowMs >= scheduledAtMs
              ? 'due'
              : 'upcoming';

        list.push({
          reminderId,
          userId: schedule.patientId || medicine.patientId,
          medicineId: schedule.medicineId,
          scheduleId,
          localDate,
          scheduledTime: timeHHMM,
          scheduledAtMs,
          timezone: tz,
          initialStatus,
        });
      }
    }
  }

  return list;
}

export function computeEffectiveReminderStatus(
  reminder,
  { nowMs = Date.now(), missedWindowMinutes = 60 } = {}
) {
  const current = reminder?.status || 'upcoming';
  if (current === 'taken' || current === 'skipped' || current === 'missed') return current;

  const scheduledAtMs = toMillisSafe(reminder.scheduledAt);
  const snoozedUntilMs = toMillisSafe(reminder.snoozedUntil);

  if (current === 'snoozed' && snoozedUntilMs > 0) {
    if (nowMs < snoozedUntilMs) return 'snoozed';
    return nowMs >= Math.max(scheduledAtMs, snoozedUntilMs) + missedWindowMinutes * 60000
      ? 'missed'
      : 'due';
  }

  if (scheduledAtMs > 0) {
    if (nowMs < scheduledAtMs) return 'upcoming';
    return nowMs >= scheduledAtMs + missedWindowMinutes * 60000 ? 'missed' : 'due';
  }
  return current;
}
