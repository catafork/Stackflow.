import crypto from 'node:crypto';
import { addDaysToIsoDate, getTodayIsoInTimezone } from './reminderEngine.js';

export const VALID_REFILL_STATUSES = new Set([
  'sufficient',
  'refill_soon',
  'refill_required',
  'out_of_stock',
  'estimate_unavailable',
]);

export const VALID_ADJUSTMENT_TYPES = new Set([
  'initial_setup',
  'purchased',
  'consumed',
  'confirmed_dose_taken',
  'damaged_or_lost',
  'correction',
]);

function roundOneDecimal(n) {
  return Math.round(n * 10) / 10;
}

function roundTwoDecimals(n) {
  return Math.round(n * 100) / 100;
}

export function generateRefillId() {
  return `RFL-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

export function generateAdjustmentId() {
  return `ADJ-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

function getFrequencyDailyMultiplier(frequency = '', daysOfWeek = []) {
  const norm = String(frequency || '').trim().toLowerCase();
  const validDays = Array.isArray(daysOfWeek) ? daysOfWeek.filter(Boolean) : [];
  if (!norm || norm.includes('as needed') || norm.includes('prn')) return null;
  if (norm === 'every other day' || norm === 'alternate days') return 0.5;
  if (norm === 'weekly' || norm === 'once weekly') {
    return (validDays.length > 0 ? validDays.length : 1) / 7;
  }
  if (
    norm === 'once daily' ||
    norm === 'twice daily' ||
    norm === 'three times daily' ||
    norm === 'four times daily' ||
    norm === 'daily'
  ) {
    return validDays.length > 0 && validDays.length < 7 ? validDays.length / 7 : 1;
  }
  if (norm === 'custom' && validDays.length > 0) return validDays.length / 7;
  return null;
}

function defaultTimesPerDay(frequency = '') {
  const norm = String(frequency || '').trim().toLowerCase();
  if (norm === 'once daily' || norm === 'daily' || norm === 'weekly' || norm === 'every other day') return 1;
  if (norm === 'twice daily') return 2;
  if (norm === 'three times daily') return 3;
  if (norm === 'four times daily') return 4;
  return 0;
}

export function estimateDailyConsumption({
  medicine = null,
  schedules = [],
  quantityPerDose = 1,
  manualDailyConsumption = null,
}) {
  const safePerDose = Number(quantityPerDose) > 0 ? Number(quantityPerDose) : 1;

  if (
    manualDailyConsumption !== null &&
    manualDailyConsumption !== undefined &&
    manualDailyConsumption !== '' &&
    Number(manualDailyConsumption) > 0
  ) {
    return {
      dailyConsumption: roundTwoDecimals(Number(manualDailyConsumption)),
      source: 'manual',
    };
  }

  if (medicine && medicine.status !== 'active') {
    return { dailyConsumption: null, source: 'unavailable' };
  }

  const medId = medicine?.docId || medicine?.medicineId || medicine?.id;
  const activeSchedules = schedules.filter(
    (s) => s.status === 'active' && (!medId || s.medicineId === medId)
  );

  if (activeSchedules.length > 0) {
    let totalDailyDoses = 0;
    for (const sch of activeSchedules) {
      const mult = getFrequencyDailyMultiplier(sch.frequency, sch.daysOfWeek);
      if (mult === null) continue;
      const timesCount =
        Array.isArray(sch.scheduledTimes) && sch.scheduledTimes.length > 0
          ? sch.scheduledTimes.length
          : defaultTimesPerDay(sch.frequency);
      if (timesCount > 0) totalDailyDoses += timesCount * mult;
    }
    if (totalDailyDoses > 0) {
      return {
        dailyConsumption: roundTwoDecimals(totalDailyDoses * safePerDose),
        source: 'schedule',
      };
    }
    return { dailyConsumption: null, source: 'unavailable' };
  }

  if (medicine) {
    const mult = getFrequencyDailyMultiplier(medicine.frequency, []);
    if (mult !== null) {
      const timesCount =
        Array.isArray(medicine.administrationTimes) && medicine.administrationTimes.length > 0
          ? medicine.administrationTimes.length
          : defaultTimesPerDay(medicine.frequency);
      if (timesCount > 0) {
        return {
          dailyConsumption: roundTwoDecimals(timesCount * mult * safePerDose),
          source: 'medicine_frequency',
        };
      }
    }
  }

  return { dailyConsumption: null, source: 'unavailable' };
}

export function computeInventoryProjection({
  inventory = {},
  medicine = null,
  schedules = [],
  todayIso = null,
  timezone = 'UTC',
}) {
  const refToday = todayIso || getTodayIsoInTimezone(timezone);
  const availableQuantity = Math.max(0, roundTwoDecimals(Number(inventory.availableQuantity ?? 0)));
  const unit = String(inventory.unit || 'tablets').trim().slice(0, 30) || 'tablets';
  const quantityPerDose =
    Number(inventory.quantityPerDose) > 0 ? roundTwoDecimals(Number(inventory.quantityPerDose)) : 1;
  const thresholdType = ['days', 'quantity', 'both'].includes(inventory.thresholdType)
    ? inventory.thresholdType
    : 'days';
  const thresholdDays = Math.max(0, Number(inventory.thresholdDays ?? 5));
  const thresholdQuantity = Math.max(0, roundTwoDecimals(Number(inventory.thresholdQuantity ?? 10)));

  const consumption = estimateDailyConsumption({
    medicine,
    schedules,
    quantityPerDose,
    manualDailyConsumption: inventory.manualDailyConsumption ?? null,
  });

  const dailyConsumption = consumption.dailyConsumption;
  const estimatedDaysRemaining =
    dailyConsumption && dailyConsumption > 0
      ? roundOneDecimal(availableQuantity / dailyConsumption)
      : null;

  const estimatedRunOutDate =
    estimatedDaysRemaining !== null
      ? addDaysToIsoDate(refToday, Math.floor(estimatedDaysRemaining))
      : null;

  const nextEstimatedRefillDate =
    estimatedDaysRemaining !== null
      ? addDaysToIsoDate(
          refToday,
          Math.max(0, Math.floor(estimatedDaysRemaining - (thresholdType === 'quantity' ? 0 : thresholdDays)))
        )
      : null;

  let refillStatus = 'sufficient';
  if (availableQuantity <= 0) {
    refillStatus = 'out_of_stock';
  } else {
    const useQty = (thresholdType === 'quantity' || thresholdType === 'both') && thresholdQuantity > 0;
    const useDays =
      (thresholdType === 'days' || thresholdType === 'both') &&
      thresholdDays > 0 &&
      estimatedDaysRemaining !== null;

    const qtyRequired = useQty && availableQuantity <= thresholdQuantity;
    const qtySoon = useQty && !qtyRequired && availableQuantity <= Math.ceil(thresholdQuantity * 1.5);
    const daysRequired = useDays && estimatedDaysRemaining <= thresholdDays;
    const daysSoon = useDays && !daysRequired && estimatedDaysRemaining <= thresholdDays + 3;

    if (qtyRequired || daysRequired) refillStatus = 'refill_required';
    else if (qtySoon || daysSoon) refillStatus = 'refill_soon';
    else if (estimatedDaysRemaining === null && !useQty) refillStatus = 'estimate_unavailable';
    else refillStatus = 'sufficient';
  }

  return {
    availableQuantity,
    unit,
    quantityPerDose,
    thresholdType,
    thresholdDays,
    thresholdQuantity,
    estimatedDailyConsumption: dailyConsumption,
    consumptionSource: consumption.source,
    estimatedDaysRemaining,
    estimatedRunOutDate,
    nextEstimatedRefillDate,
    refillStatus,
  };
}

export function buildRefillNotificationDedupeKey({ medicineId, lastRefillDate = '', refillStatus }) {
  const cycle = String(lastRefillDate || 'initial').replace(/[^A-Za-z0-9_-]/g, '');
  return `refill_${medicineId}_${cycle}_${refillStatus}`;
}
