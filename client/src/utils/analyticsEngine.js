import {
  computeCompletionStats,
  computeDailyHistory,
  computeMedicineBreakdown,
  computeMonthlyHistory,
  computeWeeklyHistory,
} from './adherenceEngine';
import { addDaysToIsoDate, getWeekdayForIsoDate } from './reminderEngine';

export const DATE_RANGE_PRESETS = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'this_week', label: 'This Week' },
  { value: 'last_week', label: 'Last Week' },
  { value: 'this_month', label: 'This Month' },
  { value: 'last_month', label: 'Last Month' },
  { value: 'custom', label: 'Custom Range' },
];

/**
 * Deduplicates reminder arrays safely by reminderId/docId so analytics never double-count.
 */
export function deduplicateReminders(reminders = []) {
  const map = new Map();
  for (const rem of reminders) {
    if (!rem) continue;
    const key = rem.reminderId || rem.docId || rem.id;
    if (!key) continue;
    map.set(key, rem);
  }
  return Array.from(map.values());
}

/**
 * Resolves a preset into inclusive `{ startDate, endDate, label }` YYYY-MM-DD bounds
 * strictly relative to `todayIso` (computed in the user's configured IANA timezone).
 */
export function resolveDateRangePreset(
  preset = 'this_week',
  todayIso,
  { customStart = '', customEnd = '' } = {}
) {
  const ref = todayIso || new Date().toISOString().slice(0, 10);
  const [y, m] = ref.split('-').map(Number);

  if (preset === 'today') {
    return { startDate: ref, endDate: ref, label: 'Today' };
  }
  if (preset === 'yesterday') {
    const yest = addDaysToIsoDate(ref, -1);
    return { startDate: yest, endDate: yest, label: 'Yesterday' };
  }
  if (preset === 'this_week') {
    return {
      startDate: addDaysToIsoDate(ref, -6),
      endDate: ref,
      label: 'Last 7 Days (This Week)',
    };
  }
  if (preset === 'last_week') {
    return {
      startDate: addDaysToIsoDate(ref, -13),
      endDate: addDaysToIsoDate(ref, -7),
      label: 'Previous 7 Days (Last Week)',
    };
  }
  if (preset === 'this_month') {
    const start = `${y}-${String(m).padStart(2, '0')}-01`;
    return { startDate: start, endDate: ref, label: 'This Month' };
  }
  if (preset === 'last_month') {
    const prevMonth = m === 1 ? 12 : m - 1;
    const prevYear = m === 1 ? y - 1 : y;
    const lastDay = new Date(Date.UTC(prevYear, prevMonth, 0)).getUTCDate();
    return {
      startDate: `${prevYear}-${String(prevMonth).padStart(2, '0')}-01`,
      endDate: `${prevYear}-${String(prevMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
      label: 'Last Month',
    };
  }

  const start = customStart || addDaysToIsoDate(ref, -6);
  const end = customEnd || ref;
  const orderedStart = start <= end ? start : end;
  const orderedEnd = start <= end ? end : start;
  return {
    startDate: orderedStart,
    endDate: orderedEnd,
    label: `${orderedStart} to ${orderedEnd}`,
  };
}

/**
 * Generates an inclusive list of YYYY-MM-DD dates (capped at 90 days for chart readability).
 */
export function enumerateDateRange(startDate, endDate, maxDays = 90) {
  const dates = [];
  if (!startDate || !endDate || startDate > endDate) return dates;
  let cursor = startDate;
  while (cursor <= endDate && dates.length < maxDays) {
    dates.push(cursor);
    cursor = addDaysToIsoDate(cursor, 1);
  }
  return dates;
}

/**
 * Computes full range analytics using actual Firestore reminders, medicines, and inventories.
 */
export function computeRangeAnalytics({
  reminders = [],
  medicines = [],
  projectedInventory = [],
  startDate,
  endDate,
  nowMs = Date.now(),
  missedWindowMinutes = 60,
}) {
  const uniqueReminders = deduplicateReminders(reminders);
  const medicineMap = {};
  for (const med of medicines) {
    const id = med.docId || med.medicineId;
    if (id) medicineMap[id] = med;
    if (med.medicineId) medicineMap[med.medicineId] = med;
  }

  const inRange = uniqueReminders.filter(
    (r) => r.localDate && r.localDate >= startDate && r.localDate <= endDate
  );

  const summary = computeCompletionStats(inRange, { nowMs, missedWindowMinutes });
  const overall = computeCompletionStats(uniqueReminders, { nowMs, missedWindowMinutes });
  const medicineBreakdown = computeMedicineBreakdown(inRange, medicineMap, {
    nowMs,
    missedWindowMinutes,
  });

  const dates = enumerateDateRange(startDate, endDate, 62);
  const dailySeries = dates.map((dateIso) => {
    const dayItems = inRange.filter((r) => r.localDate === dateIso);
    const stats = computeCompletionStats(dayItems, { nowMs, missedWindowMinutes });
    return {
      localDate: dateIso,
      label: dateIso.slice(5),
      weekday: getWeekdayForIsoDate(dateIso),
      ...stats,
    };
  });

  const activeMedicines = medicines.filter((m) => m.status === 'active').length;
  const completedMedicines = medicines.filter((m) => m.status === 'completed').length;
  const discontinuedMedicines = medicines.filter((m) => m.status === 'discontinued').length;

  const refillCounts = {
    totalTracked: projectedInventory.length,
    sufficient: 0,
    refillSoon: 0,
    refillRequired: 0,
    outOfStock: 0,
    estimateUnavailable: 0,
    needingRefill: 0,
  };

  for (const inv of projectedInventory) {
    if (inv.refillStatus === 'sufficient') refillCounts.sufficient += 1;
    else if (inv.refillStatus === 'refill_soon') {
      refillCounts.refillSoon += 1;
      refillCounts.needingRefill += 1;
    } else if (inv.refillStatus === 'refill_required') {
      refillCounts.refillRequired += 1;
      refillCounts.needingRefill += 1;
    } else if (inv.refillStatus === 'out_of_stock') {
      refillCounts.outOfStock += 1;
      refillCounts.needingRefill += 1;
    } else {
      refillCounts.estimateUnavailable += 1;
    }
  }

  return {
    startDate,
    endDate,
    summary,
    overall,
    dailySeries,
    medicineBreakdown,
    medicineCounts: {
      total: medicines.length,
      active: activeMedicines,
      completed: completedMedicines,
      discontinued: discontinuedMedicines,
    },
    refillCounts,
    doughnut: {
      taken: summary.taken,
      skipped: summary.skipped,
      missed: summary.missed,
      totalResolved: summary.taken + summary.skipped + summary.missed,
    },
  };
}

export { computeDailyHistory, computeMonthlyHistory, computeWeeklyHistory };
