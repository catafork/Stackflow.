import {
  addDaysToIsoDate,
  computeEffectiveReminderStatus,
  getWeekdayForIsoDate,
} from './reminderEngine.js';

const INVALID_OR_CANCELLED = new Set(['cancelled', 'invalid']);

/**
 * Completion Percentage = (Taken Reminders / Eligible Scheduled Reminders) * 100
 * Excludes cancelled/invalid and future unelapsed reminders from the denominator.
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

    const status = computeEffectiveReminderStatus(rem, { nowMs, missedWindowMinutes });
    if (status === 'taken') {
      taken += 1;
      eligibleCount += 1;
    } else if (status === 'skipped') {
      skipped += 1;
      eligibleCount += 1;
    } else if (status === 'missed') {
      missed += 1;
      eligibleCount += 1;
    } else if (status === 'due') {
      remaining += 1;
      eligibleCount += 1;
    } else {
      remaining += 1;
    }
  }

  return {
    totalScheduled,
    eligibleCount,
    taken,
    skipped,
    missed,
    remaining,
    completionPercent: eligibleCount > 0 ? Math.round((taken / eligibleCount) * 100) : null,
  };
}

export function computeWeeklyAdherenceSummary(
  reminders = [],
  { endDateIso, nowMs = Date.now(), missedWindowMinutes = 60 } = {}
) {
  const startDateIso = addDaysToIsoDate(endDateIso, -6);
  const days = [];
  const all = [];

  for (let i = 0; i < 7; i += 1) {
    const localDate = addDaysToIsoDate(startDateIso, i);
    const items = reminders.filter(
      (r) => r && !INVALID_OR_CANCELLED.has(r.status) && r.localDate === localDate
    );
    all.push(...items);
    days.push({
      localDate,
      weekday: getWeekdayForIsoDate(localDate),
      stats: computeCompletionStats(items, { nowMs, missedWindowMinutes }),
    });
  }

  return {
    startDateIso,
    endDateIso,
    days,
    stats: computeCompletionStats(all, { nowMs, missedWindowMinutes }),
  };
}

export function computeMedicineBreakdown(
  reminders = [],
  medicineMap = {},
  { nowMs = Date.now(), missedWindowMinutes = 60 } = {}
) {
  const grouped = {};
  for (const r of reminders) {
    if (!r || INVALID_OR_CANCELLED.has(r.status)) continue;
    const key = r.medicineId || 'unknown';
    if (!grouped[key]) grouped[key] = [];
    grouped[key].push(r);
  }

  return Object.entries(grouped).map(([medicineId, items]) => ({
    medicineId,
    medicineName: medicineMap[medicineId]?.medicineName || medicineId,
    medicineStatus: medicineMap[medicineId]?.status || 'active',
    ...computeCompletionStats(items, { nowMs, missedWindowMinutes }),
  }));
}
