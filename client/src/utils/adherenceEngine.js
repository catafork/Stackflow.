import {
  addDaysToIsoDate,
  computeEffectiveReminderStatus,
  getWeekdayForIsoDate,
  toMillisSafe,
} from './reminderEngine';

const INVALID_OR_CANCELLED = new Set(['cancelled', 'invalid']);

/**
 * Computes Completion Percentage strictly using:
 *   Completion Percentage = (Taken Reminders / Eligible Scheduled Reminders) * 100
 * Excludes cancelled/invalid and future unelapsed reminders from the denominator,
 * while clearly distinguishing Taken, Skipped, Missed, and Remaining counts.
 */
export function computeCompletionStats(
  reminders = [],
  { nowMs = Date.now(), missedWindowMinutes = 60 } = {}
) {
  let totalScheduled = 0;
  let eligibleCount = 0;
  let taken = 0;
  let skipped = 0;
  let missed = 0;
  let remaining = 0;

  for (const rem of reminders) {
    if (!rem || INVALID_OR_CANCELLED.has(rem.status)) continue;
    totalScheduled += 1;

    const effectiveStatus = computeEffectiveReminderStatus(rem, {
      nowMs,
      missedWindowMinutes,
    });

    if (effectiveStatus === 'taken') {
      taken += 1;
      eligibleCount += 1;
    } else if (effectiveStatus === 'skipped') {
      skipped += 1;
      eligibleCount += 1;
    } else if (effectiveStatus === 'missed') {
      missed += 1;
      eligibleCount += 1;
    } else if (effectiveStatus === 'due') {
      remaining += 1;
      eligibleCount += 1;
    } else {
      // upcoming / snoozed future reminders are scheduled, not yet elapsed/eligible
      remaining += 1;
    }
  }

  const completionPercent =
    eligibleCount > 0 ? Math.round((taken / eligibleCount) * 100) : null;

  return {
    totalScheduled,
    eligibleCount,
    taken,
    skipped,
    missed,
    remaining,
    completionPercent,
  };
}

export function getCompletionIndicatorLevel(stats) {
  if (!stats || stats.eligibleCount === 0) return 'none';
  if (stats.completionPercent >= 80) return 'high';
  if (stats.completionPercent >= 40) return 'partial';
  return 'low';
}

function enrichReminderRow(rem, medicineMap, { nowMs, missedWindowMinutes }) {
  const med = medicineMap[rem.medicineId] || null;
  const effectiveStatus = computeEffectiveReminderStatus(rem, {
    nowMs,
    missedWindowMinutes,
  });
  return {
    ...rem,
    effectiveStatus,
    medicineName: med?.medicineName || rem.medicineId || 'Unknown Medicine',
    medicineStrength: med?.strength || '',
    dosageInstructions: med?.dosageInstructions || '',
    medicineStatus: med?.status || 'active',
    confirmationTimeMs:
      effectiveStatus === 'taken'
        ? toMillisSafe(rem.takenAt)
        : effectiveStatus === 'skipped'
          ? toMillisSafe(rem.skippedAt)
          : 0,
  };
}

export function computeMedicineBreakdown(
  reminders = [],
  medicineMap = {},
  { nowMs = Date.now(), missedWindowMinutes = 60 } = {}
) {
  const byMedicine = {};
  for (const rem of reminders) {
    if (!rem || INVALID_OR_CANCELLED.has(rem.status)) continue;
    const medId = rem.medicineId || 'unknown';
    if (!byMedicine[medId]) byMedicine[medId] = [];
    byMedicine[medId].push(rem);
  }

  return Object.entries(byMedicine)
    .map(([medicineId, items]) => {
      const med = medicineMap[medicineId] || null;
      const stats = computeCompletionStats(items, { nowMs, missedWindowMinutes });
      return {
        medicineId,
        medicineName: med?.medicineName || medicineId,
        strength: med?.strength || '',
        dosageInstructions: med?.dosageInstructions || '',
        medicineStatus: med?.status || 'active',
        ...stats,
      };
    })
    .sort((a, b) => a.medicineName.localeCompare(b.medicineName));
}

/**
 * Daily Medicine History for a single localDate ('YYYY-MM-DD').
 */
export function computeDailyHistory(
  reminders = [],
  medicineMap = {},
  { localDate, medicineId = 'all', nowMs = Date.now(), missedWindowMinutes = 60 } = {}
) {
  const filtered = reminders.filter((r) => {
    if (!r || INVALID_OR_CANCELLED.has(r.status)) return false;
    if (localDate && r.localDate !== localDate) return false;
    if (medicineId !== 'all' && r.medicineId !== medicineId) return false;
    return true;
  });

  const rows = filtered
    .map((r) => enrichReminderRow(r, medicineMap, { nowMs, missedWindowMinutes }))
    .sort((a, b) => toMillisSafe(a.scheduledAt) - toMillisSafe(b.scheduledAt));

  const stats = computeCompletionStats(filtered, { nowMs, missedWindowMinutes });
  return {
    localDate,
    rows,
    stats,
  };
}

/**
 * Seven-Day Weekly Medicine History ending on `endDateIso` (inclusive).
 */
export function computeWeeklyHistory(
  reminders = [],
  medicineMap = {},
  { endDateIso, medicineId = 'all', nowMs = Date.now(), missedWindowMinutes = 60 } = {}
) {
  const startDateIso = addDaysToIsoDate(endDateIso, -6);
  const days = [];
  const weekReminders = [];

  for (let i = 0; i < 7; i += 1) {
    const dateIso = addDaysToIsoDate(startDateIso, i);
    const dayItems = reminders.filter((r) => {
      if (!r || INVALID_OR_CANCELLED.has(r.status)) return false;
      if (r.localDate !== dateIso) return false;
      if (medicineId !== 'all' && r.medicineId !== medicineId) return false;
      return true;
    });
    weekReminders.push(...dayItems);
    const stats = computeCompletionStats(dayItems, { nowMs, missedWindowMinutes });
    days.push({
      localDate: dateIso,
      weekday: getWeekdayForIsoDate(dateIso),
      dayNumber: Number(dateIso.slice(8, 10)),
      stats,
      indicator: getCompletionIndicatorLevel(stats),
    });
  }

  return {
    startDateIso,
    endDateIso,
    days,
    stats: computeCompletionStats(weekReminders, { nowMs, missedWindowMinutes }),
    medicineBreakdown: computeMedicineBreakdown(weekReminders, medicineMap, {
      nowMs,
      missedWindowMinutes,
    }),
  };
}

/**
 * Monthly Medicine History & Calendar Grid for `(year, month)` where month is 1..12.
 */
export function computeMonthlyHistory(
  reminders = [],
  medicineMap = {},
  { year, month, medicineId = 'all', nowMs = Date.now(), missedWindowMinutes = 60 } = {}
) {
  const mm = String(month).padStart(2, '0');
  const monthPrefix = `${year}-${mm}`;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const firstWeekdayIndex = new Date(Date.UTC(year, month - 1, 1)).getUTCDay(); // 0=Sun..6=Sat

  const monthReminders = reminders.filter((r) => {
    if (!r || INVALID_OR_CANCELLED.has(r.status)) return false;
    if (!r.localDate || !r.localDate.startsWith(monthPrefix)) return false;
    if (medicineId !== 'all' && r.medicineId !== medicineId) return false;
    return true;
  });

  const byDate = {};
  for (const r of monthReminders) {
    if (!byDate[r.localDate]) byDate[r.localDate] = [];
    byDate[r.localDate].push(r);
  }

  const calendarCells = [];
  for (let pad = 0; pad < firstWeekdayIndex; pad += 1) {
    calendarCells.push({ isPadding: true, key: `pad-${pad}` });
  }

  for (let day = 1; day <= daysInMonth; day += 1) {
    const dd = String(day).padStart(2, '0');
    const localDate = `${year}-${mm}-${dd}`;
    const dayItems = byDate[localDate] || [];
    const stats = computeCompletionStats(dayItems, { nowMs, missedWindowMinutes });
    calendarCells.push({
      isPadding: false,
      key: localDate,
      localDate,
      dayNumber: day,
      weekday: getWeekdayForIsoDate(localDate),
      stats,
      indicator: getCompletionIndicatorLevel(stats),
    });
  }

  return {
    year,
    month,
    monthPrefix,
    daysInMonth,
    calendarCells,
    stats: computeCompletionStats(monthReminders, { nowMs, missedWindowMinutes }),
    medicineBreakdown: computeMedicineBreakdown(monthReminders, medicineMap, {
      nowMs,
      missedWindowMinutes,
    }),
  };
}

/**
 * Overall Medicine Adherence Report combining overall, 7-day, 30-day, and medicine breakdowns.
 */
export function computeAdherenceReport(
  reminders = [],
  medicineMap = {},
  { todayIso, nowMs = Date.now(), missedWindowMinutes = 60 } = {}
) {
  const validReminders = reminders.filter((r) => r && !INVALID_OR_CANCELLED.has(r.status));
  const overall = computeCompletionStats(validReminders, { nowMs, missedWindowMinutes });
  const weekly = computeWeeklyHistory(validReminders, medicineMap, {
    endDateIso: todayIso,
    nowMs,
    missedWindowMinutes,
  });

  const start30 = addDaysToIsoDate(todayIso, -29);
  const last30Items = validReminders.filter(
    (r) => r.localDate && r.localDate >= start30 && r.localDate <= todayIso
  );
  const last30Stats = computeCompletionStats(last30Items, { nowMs, missedWindowMinutes });

  const medicineBreakdown = computeMedicineBreakdown(validReminders, medicineMap, {
    nowMs,
    missedWindowMinutes,
  });

  const skippedSummary = validReminders
    .filter(
      (r) =>
        computeEffectiveReminderStatus(r, { nowMs, missedWindowMinutes }) === 'skipped'
    )
    .map((r) => enrichReminderRow(r, medicineMap, { nowMs, missedWindowMinutes }))
    .sort((a, b) => toMillisSafe(b.skippedAt) - toMillisSafe(a.skippedAt))
    .slice(0, 10);

  const missedSummary = validReminders
    .filter(
      (r) =>
        computeEffectiveReminderStatus(r, { nowMs, missedWindowMinutes }) === 'missed'
    )
    .map((r) => enrichReminderRow(r, medicineMap, { nowMs, missedWindowMinutes }))
    .sort((a, b) => toMillisSafe(b.scheduledAt) - toMillisSafe(a.scheduledAt))
    .slice(0, 10);

  return {
    overall,
    weekly,
    last30Stats,
    medicineBreakdown,
    skippedSummary,
    missedSummary,
  };
}
