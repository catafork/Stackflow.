import { addDaysToIsoDate, getTodayIsoInTimezone } from './reminderEngine';

export const INVENTORY_UNITS = [
  'tablets',
  'capsules',
  'ml',
  'drops',
  'puffs',
  'sachets',
  'patches',
  'injections',
  'bottles',
  'units',
];

export const THRESHOLD_TYPES = [
  { value: 'days', label: 'Estimated Remaining Days' },
  { value: 'quantity', label: 'Remaining Quantity' },
  { value: 'both', label: 'Both Days & Quantity (Whichever First)' },
];

export const ADJUSTMENT_TYPES = [
  { value: 'purchased', label: 'New Medicine Purchased', direction: 'add' },
  { value: 'consumed', label: 'Medicine Consumed (Manual)', direction: 'subtract' },
  { value: 'damaged_or_lost', label: 'Damaged or Lost', direction: 'subtract' },
  { value: 'correction', label: 'Manual Quantity Correction (Set Exact)', direction: 'set' },
];

export const REFILL_STATUS_META = {
  sufficient: {
    label: 'Sufficient Supply',
    badgeClass: 'badge-success',
    color: '#15803d',
    priority: 4,
  },
  refill_soon: {
    label: 'Refill Soon',
    badgeClass: 'badge-warning',
    color: '#d97706',
    priority: 2,
  },
  refill_required: {
    label: 'Refill Required',
    badgeClass: 'badge-danger',
    color: '#dc2626',
    priority: 1,
  },
  out_of_stock: {
    label: 'Out of Stock',
    badgeClass: 'badge-danger',
    color: '#991b1b',
    priority: 0,
  },
  estimate_unavailable: {
    label: 'Estimate Unavailable',
    badgeClass: 'badge-neutral',
    color: '#64748b',
    priority: 3,
  },
};

function roundOneDecimal(n) {
  return Math.round(n * 10) / 10;
}

function roundTwoDecimals(n) {
  return Math.round(n * 100) / 100;
}

function getFrequencyDailyMultiplier(frequency = '', daysOfWeek = []) {
  const norm = String(frequency || '').trim().toLowerCase();
  const validDays = Array.isArray(daysOfWeek) ? daysOfWeek.filter(Boolean) : [];

  if (!norm) return null;
  if (norm.includes('as needed') || norm.includes('prn')) return null;

  if (norm === 'every other day' || norm === 'alternate days') {
    return 0.5;
  }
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
  if (norm === 'custom') {
    if (validDays.length > 0) return validDays.length / 7;
    return null;
  }
  return null;
}

function defaultTimesPerDayForFrequency(frequency = '') {
  const norm = String(frequency || '').trim().toLowerCase();
  if (norm === 'once daily' || norm === 'daily' || norm === 'weekly' || norm === 'every other day') {
    return 1;
  }
  if (norm === 'twice daily') return 2;
  if (norm === 'three times daily') return 3;
  if (norm === 'four times daily') return 4;
  return 0;
}

/**
 * Estimates daily consumption from existing active schedules (single source of truth)
 * or an explicit user-entered manual override.
 * Never invents values for PRN / irregular custom schedules without consumption data.
 */
export function estimateDailyConsumption({
  medicine = null,
  schedules = [],
  quantityPerDose = 1,
  manualDailyConsumption = null,
}) {
  const qtyPerDose = Number(quantityPerDose);
  const safePerDose = Number.isFinite(qtyPerDose) && qtyPerDose > 0 ? qtyPerDose : 1;

  if (
    manualDailyConsumption !== null &&
    manualDailyConsumption !== undefined &&
    manualDailyConsumption !== '' &&
    Number(manualDailyConsumption) > 0
  ) {
    return {
      dailyConsumption: roundTwoDecimals(Number(manualDailyConsumption)),
      source: 'manual',
      basisLabel: 'Manual daily estimate',
    };
  }

  if (medicine && medicine.status !== 'active') {
    return {
      dailyConsumption: null,
      source: 'unavailable',
      basisLabel: `Medicine is ${medicine.status}`,
    };
  }

  const medId = medicine?.docId || medicine?.medicineId;
  const activeSchedules = schedules.filter(
    (s) => s.status === 'active' && (!medId || s.medicineId === medId)
  );

  if (activeSchedules.length > 0) {
    let totalDailyDoses = 0;
    let hasIrregularOnly = false;

    for (const sch of activeSchedules) {
      const mult = getFrequencyDailyMultiplier(sch.frequency, sch.daysOfWeek);
      if (mult === null) {
        hasIrregularOnly = true;
        continue;
      }
      const timesCount =
        Array.isArray(sch.scheduledTimes) && sch.scheduledTimes.length > 0
          ? sch.scheduledTimes.length
          : defaultTimesPerDayForFrequency(sch.frequency);
      if (timesCount > 0) {
        totalDailyDoses += timesCount * mult;
      }
    }

    if (totalDailyDoses > 0) {
      return {
        dailyConsumption: roundTwoDecimals(totalDailyDoses * safePerDose),
        source: 'schedule',
        basisLabel: `Estimated from ${activeSchedules.length} active schedule${activeSchedules.length > 1 ? 's' : ''}`,
      };
    }

    if (hasIrregularOnly) {
      return {
        dailyConsumption: null,
        source: 'unavailable',
        basisLabel: 'Irregular/custom schedule — enter manual daily consumption to estimate',
      };
    }
  }

  // Fallback to medicine-level frequency & administrationTimes if no separate schedule doc exists yet
  if (medicine) {
    const mult = getFrequencyDailyMultiplier(medicine.frequency, []);
    if (mult !== null) {
      const timesCount =
        Array.isArray(medicine.administrationTimes) && medicine.administrationTimes.length > 0
          ? medicine.administrationTimes.length
          : defaultTimesPerDayForFrequency(medicine.frequency);
      if (timesCount > 0) {
        return {
          dailyConsumption: roundTwoDecimals(timesCount * mult * safePerDose),
          source: 'medicine_frequency',
          basisLabel: `Estimated from prescribed frequency (${medicine.frequency})`,
        };
      }
    }
  }

  return {
    dailyConsumption: null,
    source: 'unavailable',
    basisLabel: 'Consumption rate unavailable — add a schedule or manual daily estimate',
  };
}

/**
 * Computes full estimated supply, run-out date, refill date, and refill status:
 *   Estimated Remaining Days = Available Quantity / Estimated Daily Consumption
 */
export function computeInventoryProjection({
  inventory = {},
  medicine = null,
  schedules = [],
  todayIso = null,
  timezone = 'UTC',
}) {
  const refToday = todayIso || getTodayIsoInTimezone(timezone);
  const availableQuantity = Math.max(0, roundTwoDecimals(Number(inventory.availableQuantity ?? 0)));
  const unit = String(inventory.unit || 'tablets').trim() || 'tablets';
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

  const daysUntilRefillAlert =
    estimatedDaysRemaining !== null
      ? Math.max(0, Math.floor(estimatedDaysRemaining - (thresholdType === 'quantity' ? 0 : thresholdDays)))
      : null;

  const nextEstimatedRefillDate =
    daysUntilRefillAlert !== null ? addDaysToIsoDate(refToday, daysUntilRefillAlert) : null;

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

    if (qtyRequired || daysRequired) {
      refillStatus = 'refill_required';
    } else if (qtySoon || daysSoon) {
      refillStatus = 'refill_soon';
    } else if (estimatedDaysRemaining === null && !useQty) {
      refillStatus = 'estimate_unavailable';
    } else {
      refillStatus = 'sufficient';
    }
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
    consumptionBasisLabel: consumption.basisLabel,
    estimatedDaysRemaining,
    estimatedRunOutDate,
    nextEstimatedRefillDate,
    refillStatus,
    refillStatusLabel: REFILL_STATUS_META[refillStatus]?.label || refillStatus,
    isEstimate: estimatedDaysRemaining !== null,
  };
}

export function shouldTriggerRefillNotification(refillStatus) {
  return (
    refillStatus === 'refill_soon' ||
    refillStatus === 'refill_required' ||
    refillStatus === 'out_of_stock'
  );
}

export function buildRefillNotificationDedupeKey({ medicineId, lastRefillDate = '', refillStatus }) {
  const cycle = String(lastRefillDate || 'initial').replace(/[^A-Za-z0-9_-]/g, '');
  return `refill_${medicineId}_${cycle}_${refillStatus}`;
}

export function summarizeRefillPortfolio(projectedItems = []) {
  const counts = {
    totalTracked: projectedItems.length,
    sufficient: 0,
    refillSoon: 0,
    refillRequired: 0,
    outOfStock: 0,
    estimateUnavailable: 0,
    needingAttention: 0,
  };

  for (const item of projectedItems) {
    const s = item.refillStatus;
    if (s === 'sufficient') counts.sufficient += 1;
    else if (s === 'refill_soon') {
      counts.refillSoon += 1;
      counts.needingAttention += 1;
    } else if (s === 'refill_required') {
      counts.refillRequired += 1;
      counts.needingAttention += 1;
    } else if (s === 'out_of_stock') {
      counts.outOfStock += 1;
      counts.needingAttention += 1;
    } else {
      counts.estimateUnavailable += 1;
    }
  }

  const upcomingRefills = projectedItems
    .filter((i) => i.nextEstimatedRefillDate || i.refillStatus === 'out_of_stock' || i.refillStatus === 'refill_required')
    .sort((a, b) => {
      const pa = REFILL_STATUS_META[a.refillStatus]?.priority ?? 9;
      const pb = REFILL_STATUS_META[b.refillStatus]?.priority ?? 9;
      if (pa !== pb) return pa - pb;
      return String(a.estimatedRunOutDate || '9999-99-99').localeCompare(
        String(b.estimatedRunOutDate || '9999-99-99')
      );
    });

  return { counts, upcomingRefills };
}

export function validateInventoryForm(values = {}) {
  const errors = {};
  const qty = Number(values.availableQuantity);
  if (values.availableQuantity === '' || !Number.isFinite(qty) || qty < 0) {
    errors.availableQuantity = 'Enter a valid available quantity (0 or greater).';
  }
  const perDose = Number(values.quantityPerDose);
  if (!Number.isFinite(perDose) || perDose <= 0 || perDose > 100) {
    errors.quantityPerDose = 'Quantity per dose must be greater than 0.';
  }
  if (!values.unit || !String(values.unit).trim()) {
    errors.unit = 'Select or enter a quantity unit.';
  }
  const thresholdType = values.thresholdType || 'days';
  if ((thresholdType === 'days' || thresholdType === 'both') && Number(values.thresholdDays) < 1) {
    errors.thresholdDays = 'Enter a refill threshold of at least 1 day.';
  }
  if (
    (thresholdType === 'quantity' || thresholdType === 'both') &&
    Number(values.thresholdQuantity) < 1
  ) {
    errors.thresholdQuantity = 'Enter a refill quantity threshold of at least 1.';
  }
  if (
    values.manualDailyConsumption !== '' &&
    values.manualDailyConsumption !== null &&
    values.manualDailyConsumption !== undefined &&
    Number(values.manualDailyConsumption) <= 0
  ) {
    errors.manualDailyConsumption = 'Manual daily consumption must be greater than 0 or left blank.';
  }
  return errors;
}
