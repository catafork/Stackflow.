import {
  computeCompletionStats,
  computeMedicineBreakdown,
  computeWeeklyAdherenceSummary,
} from './adherenceEngine.js';
import { addDaysToIsoDate, getWeekdayForIsoDate } from './reminderEngine.js';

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

export function resolveDateRangePreset(
  preset = 'this_week',
  todayIso,
  { customStart = '', customEnd = '' } = {}
) {
  const ref = todayIso || new Date().toISOString().slice(0, 10);
  const [y, m] = ref.split('-').map(Number);

  if (preset === 'today') return { startDate: ref, endDate: ref };
  if (preset === 'yesterday') {
    const yest = addDaysToIsoDate(ref, -1);
    return { startDate: yest, endDate: yest };
  }
  if (preset === 'this_week') return { startDate: addDaysToIsoDate(ref, -6), endDate: ref };
  if (preset === 'last_week') {
    return { startDate: addDaysToIsoDate(ref, -13), endDate: addDaysToIsoDate(ref, -7) };
  }
  if (preset === 'this_month') {
    return { startDate: `${y}-${String(m).padStart(2, '0')}-01`, endDate: ref };
  }
  if (preset === 'last_month') {
    const prevMonth = m === 1 ? 12 : m - 1;
    const prevYear = m === 1 ? y - 1 : y;
    const lastDay = new Date(Date.UTC(prevYear, prevMonth, 0)).getUTCDate();
    return {
      startDate: `${prevYear}-${String(prevMonth).padStart(2, '0')}-01`,
      endDate: `${prevYear}-${String(prevMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
    };
  }

  const start = customStart || addDaysToIsoDate(ref, -6);
  const end = customEnd || ref;
  return start <= end ? { startDate: start, endDate: end } : { startDate: end, endDate: start };
}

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
    const id = med.docId || med.medicineId || med.id;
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

  const dates = [];
  let cursor = startDate;
  while (cursor <= endDate && dates.length < 62) {
    dates.push(cursor);
    cursor = addDaysToIsoDate(cursor, 1);
  }

  const dailySeries = dates.map((dateIso) => {
    const dayItems = inRange.filter((r) => r.localDate === dateIso);
    const stats = computeCompletionStats(dayItems, { nowMs, missedWindowMinutes });
    return {
      localDate: dateIso,
      weekday: getWeekdayForIsoDate(dateIso),
      ...stats,
    };
  });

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
      active: medicines.filter((m) => m.status === 'active').length,
      completed: medicines.filter((m) => m.status === 'completed').length,
      discontinued: medicines.filter((m) => m.status === 'discontinued').length,
    },
    refillCounts,
  };
}

export { computeCompletionStats, computeMedicineBreakdown, computeWeeklyAdherenceSummary };
