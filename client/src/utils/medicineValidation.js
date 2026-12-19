import { toMillis } from './patientValidation';

export const ADMINISTRATION_ROUTES = [
  'Oral',
  'Sublingual',
  'Topical',
  'Inhalation',
  'Injection',
  'Ophthalmic',
  'Otic',
  'Nasal',
  'Transdermal',
  'Other',
];

export const FREQUENCY_OPTIONS = [
  'Once daily',
  'Twice daily',
  'Three times daily',
  'Four times daily',
  'Every 8 hours',
  'Every 12 hours',
  'Weekly',
  'Specific days',
  'Custom',
  'As directed',
];

export const DAYS_OF_WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export const MEDICINE_STATUS_FILTERS = [
  { value: 'all', label: 'All Statuses' },
  { value: 'active', label: 'Active Medicines' },
  { value: 'completed', label: 'Completed Medicines' },
  { value: 'discontinued', label: 'Discontinued Medicines' },
];

export const MEDICINE_SORT_OPTIONS = [
  { value: 'newest', label: 'Recently Added' },
  { value: 'oldest', label: 'Oldest First' },
  { value: 'name_asc', label: 'Medicine Name A–Z' },
  { value: 'name_desc', label: 'Medicine Name Z–A' },
];

export const AUDIT_ACTION_LABELS = {
  medicine_created: 'Medicine Created',
  medicine_updated: 'Medicine Updated',
  schedule_created: 'Schedule Created',
  schedule_updated: 'Schedule Updated',
  schedule_paused: 'Schedule Paused',
  schedule_discontinued: 'Schedule Discontinued',
  medicine_completed: 'Medicine Completed',
  medicine_discontinued: 'Medicine Discontinued',
  medicine_deleted: 'Medicine Deleted',
  medicine_deletion_requested: 'Deletion Requested (Pending Confirmation)',
  medicine_deletion_approved: 'Deletion Confirmed by Owner',
  medicine_deletion_rejected: 'Deletion Declined by Owner',
};

export const COMMON_TIMEZONES = [
  'Asia/Kathmandu',
  'Asia/Kolkata',
  'UTC',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Berlin',
  'Asia/Singapore',
  'Australia/Sydney',
];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function getBrowserTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function getTodayIsoDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function makeCode(prefix, length = 6) {
  const year = new Date().getFullYear();
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < length; i += 1) {
    suffix += chars[Math.floor(Math.random() * chars.length)];
  }
  return `${prefix}-${year}-${suffix}`;
}

export function generateMedicineId() {
  return makeCode('MED', 6);
}

export function generateScheduleId() {
  return makeCode('SCH', 6);
}

export function generateAuditLogId() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 6; i += 1) {
    suffix += chars[Math.floor(Math.random() * chars.length)];
  }
  return `LOG-${Date.now().toString(36).toUpperCase()}-${suffix}`;
}

export function normalizeTimes(times = []) {
  if (!Array.isArray(times)) return [];
  const valid = times
    .map((t) => String(t || '').trim())
    .filter((t) => TIME_RE.test(t));
  return [...new Set(valid)].sort();
}

export function normalizeDaysOfWeek(days = []) {
  if (!Array.isArray(days)) return [];
  return DAYS_OF_WEEK.filter((d) => days.includes(d));
}

export function formatTime12Hour(time24 = '') {
  if (!TIME_RE.test(time24)) return time24 || '—';
  const [hhStr, mm] = time24.split(':');
  const hh = Number(hhStr);
  const period = hh >= 12 ? 'PM' : 'AM';
  const h12 = hh % 12 || 12;
  return `${h12}:${mm} ${period}`;
}

export function validateMedicineForm(values, { isUpdate = false } = {}) {
  const errors = {};

  if (!isUpdate && (!values.patientId || values.patientId.trim().length < 4)) {
    errors.patientId = 'Please select an assigned patient.';
  }

  if (!values.medicineName || values.medicineName.trim().length < 2) {
    errors.medicineName = 'Medicine name must be at least 2 characters.';
  }

  if (!values.strength || values.strength.trim().length < 1) {
    errors.strength = 'Medicine strength is required (e.g., 500 mg).';
  }

  if (!values.dosageInstructions || values.dosageInstructions.trim().length < 2) {
    errors.dosageInstructions = 'Verified dosage instructions from the prescription are required.';
  }

  if (!values.administrationRoute || !values.administrationRoute.trim()) {
    errors.administrationRoute = 'Select a route of administration.';
  }

  if (!values.frequency || !values.frequency.trim()) {
    errors.frequency = 'Select the prescribed frequency.';
  }

  if (
    values.frequency === 'Custom' &&
    (!values.customFrequency || values.customFrequency.trim().length < 2)
  ) {
    errors.customFrequency = 'Describe the prescribed custom frequency (e.g., Every other morning).';
  }

  if (Array.isArray(values.administrationTimes) && values.administrationTimes.length > 0) {
    const hasInvalid = values.administrationTimes.some(
      (t) => String(t || '').trim() && !TIME_RE.test(String(t).trim())
    );
    if (hasInvalid) {
      errors.administrationTimes = 'All administration times must use 24-hour HH:MM format.';
    }
  }

  if (!values.startDate || !DATE_RE.test(values.startDate)) {
    errors.startDate = 'Start date is required.';
  }

  if (values.endDate) {
    if (!DATE_RE.test(values.endDate)) {
      errors.endDate = 'Enter a valid end date.';
    } else if (values.startDate && values.endDate < values.startDate) {
      errors.endDate = 'End date cannot be earlier than start date.';
    }
  }

  if (!isUpdate && !values.verifiedByPharmacist) {
    errors.verifiedByPharmacist =
      'You must confirm that all medicine details match a verified prescription or clinical instruction.';
  }

  return errors;
}

export function validateScheduleForm(values, medicine = null) {
  const errors = {};
  const rawTimes = Array.isArray(values.scheduledTimes) ? values.scheduledTimes : [];
  const validTimes = normalizeTimes(rawTimes);
  const daysOfWeek = normalizeDaysOfWeek(values.daysOfWeek || []);

  if (!values.frequency || !values.frequency.trim()) {
    errors.frequency = 'Schedule frequency is required.';
  }

  if (rawTimes.some((t) => String(t || '').trim() && !TIME_RE.test(String(t).trim()))) {
    errors.scheduledTimes = 'All reminder times must use valid 24-hour HH:MM format.';
  } else if (validTimes.length === 0) {
    errors.scheduledTimes = 'Add at least one daily scheduled time.';
  } else if (validTimes.length > 12) {
    errors.scheduledTimes = 'Maximum 12 reminder times per schedule.';
  }

  if (!values.startDate || !DATE_RE.test(values.startDate)) {
    errors.startDate = 'Schedule start date is required.';
  }

  if (values.endDate) {
    if (!DATE_RE.test(values.endDate)) {
      errors.endDate = 'Enter a valid schedule end date.';
    } else if (values.startDate && values.endDate < values.startDate) {
      errors.endDate = 'Schedule end date cannot be earlier than start date.';
    }
  }

  if (medicine) {
    if (medicine.startDate && values.startDate && values.startDate < medicine.startDate) {
      errors.startDate = `Schedule cannot start before prescribed treatment start date (${medicine.startDate}).`;
    }
    if (medicine.endDate) {
      if (!values.endDate) {
        errors.endDate = `Schedule must end on or before prescribed end date (${medicine.endDate}).`;
      } else if (values.endDate > medicine.endDate) {
        errors.endDate = `Schedule cannot extend past prescribed treatment end date (${medicine.endDate}).`;
      }
    }
  }

  if (values.frequency === 'Specific days' && daysOfWeek.length === 0) {
    errors.daysOfWeek = 'Select at least one prescribed day of the week.';
  }

  if (
    values.frequency === 'Custom' &&
    (!values.customFrequency || values.customFrequency.trim().length < 2)
  ) {
    errors.customFrequency = 'Specify the prescribed custom schedule frequency.';
  }

  if (!values.timezone || !values.timezone.trim()) {
    errors.timezone = 'Patient local time zone is required.';
  }

  return errors;
}

export function detectDuplicateSchedule(existingSchedules = [], candidate, excludeScheduleId = null) {
  const candidateTimesKey = normalizeTimes(candidate.scheduledTimes).join(',');
  const candidateDaysKey = normalizeDaysOfWeek(candidate.daysOfWeek).join(',');

  return (
    existingSchedules.find((sch) => {
      if (excludeScheduleId && (sch.scheduleId === excludeScheduleId || sch.id === excludeScheduleId)) {
        return false;
      }
      if (sch.status !== 'active' && sch.status !== 'paused') return false;

      const existingTimesKey = normalizeTimes(sch.scheduledTimes).join(',');
      const existingDaysKey = normalizeDaysOfWeek(sch.daysOfWeek).join(',');
      if (existingTimesKey !== candidateTimesKey || existingDaysKey !== candidateDaysKey) {
        return false;
      }

      const existingEnd = sch.endDate || '9999-12-31';
      const candidateEnd = candidate.endDate || '9999-12-31';
      return sch.startDate <= candidateEnd && candidate.startDate <= existingEnd;
    }) || null
  );
}

export function filterAndSortMedicines(
  medicines = [],
  {
    search = '',
    statusFilter = 'all',
    patientFilter = 'all',
    startDateFrom = '',
    endDateTo = '',
    sortBy = 'newest',
  } = {},
  patientMap = {}
) {
  const q = search.trim().toLowerCase();

  const filtered = medicines.filter((med) => {
    if (statusFilter !== 'all' && med.status !== statusFilter) return false;
    if (patientFilter !== 'all' && med.patientId !== patientFilter) return false;
    if (startDateFrom && med.startDate && med.startDate < startDateFrom) return false;
    if (endDateTo && med.endDate && med.endDate > endDateTo) return false;

    if (!q) return true;

    const patient = patientMap[med.patientId];
    const patientName = (patient?.fullName || '').toLowerCase();
    const patientCode = (patient?.patientId || med.patientId || '').toLowerCase();
    const medName = (med.medicineName || '').toLowerCase();
    const genericName = (med.genericName || '').toLowerCase();
    const medId = (med.medicineId || '').toLowerCase();
    const rxId = (med.prescriptionId || '').toLowerCase();

    return (
      medName.includes(q) ||
      genericName.includes(q) ||
      medId.includes(q) ||
      patientName.includes(q) ||
      patientCode.includes(q) ||
      rxId.includes(q)
    );
  });

  return [...filtered].sort((a, b) => {
    switch (sortBy) {
      case 'oldest':
        return toMillis(a.createdAt) - toMillis(b.createdAt);
      case 'name_asc':
        return (a.medicineName || '').localeCompare(b.medicineName || '', undefined, {
          sensitivity: 'base',
        });
      case 'name_desc':
        return (b.medicineName || '').localeCompare(a.medicineName || '', undefined, {
          sensitivity: 'base',
        });
      case 'newest':
      default:
        return toMillis(b.createdAt) - toMillis(a.createdAt);
    }
  });
}

/**
 * Builds a chronological list of upcoming scheduled doses strictly inside each active
 * schedule's prescribed [startDate, endDate] period.
 */
export function buildUpcomingScheduleList(
  schedules = [],
  medicineMap = {},
  patientMap = {},
  referenceDateIso = getTodayIsoDate()
) {
  const items = [];

  for (const sch of schedules) {
    if (sch.status !== 'active') continue;
    const med = medicineMap[sch.medicineId];
    if (med && med.status !== 'active') continue;

    // Exclude schedules outside their prescribed treatment period
    if (sch.endDate && sch.endDate < referenceDateIso) continue;
    const effectiveDate = sch.startDate && sch.startDate > referenceDateIso ? sch.startDate : referenceDateIso;
    const times = normalizeTimes(sch.scheduledTimes || []);
    const patient = patientMap[sch.patientId];

    for (const time of times) {
      items.push({
        key: `${sch.scheduleId || sch.id}_${effectiveDate}_${time}`,
        scheduleId: sch.scheduleId || sch.id,
        medicineId: sch.medicineId,
        patientId: sch.patientId,
        patientName: patient?.fullName || sch.patientId,
        medicineName: med?.medicineName || sch.medicineId,
        strength: med?.strength || '',
        dosageInstructions: sch.dosageInstructions || med?.dosageInstructions || '',
        scheduledDate: effectiveDate,
        scheduledTime: time,
        timezone: sch.timezone || 'UTC',
        medicineStatus: med?.status || 'active',
        scheduleStatus: sch.status,
      });
    }
  }

  return items.sort((a, b) => {
    const dateCmp = a.scheduledDate.localeCompare(b.scheduledDate);
    if (dateCmp !== 0) return dateCmp;
    return a.scheduledTime.localeCompare(b.scheduledTime);
  });
}

export function computeDashboardMetrics(patients = [], medicines = [], schedules = [], recentDays = 30) {
  const cutoffMs = Date.now() - recentDays * 24 * 60 * 60 * 1000;
  const activePatients = patients.filter((p) => p.status !== 'inactive').length;
  const activeMedicines = medicines.filter((m) => m.status === 'active');

  const activeScheduledMedicineIds = new Set(
    schedules
      .filter((s) => s.status === 'active')
      .map((s) => s.medicineId)
  );

  const scheduledMedicinesCount = activeMedicines.filter((m) =>
    activeScheduledMedicineIds.has(m.medicineId || m.id)
  ).length;

  // Count distinct recently updated prescription references (or recently updated prescribed medicines)
  const recentRxKeys = new Set();
  for (const med of medicines) {
    const updatedMs = toMillis(med.updatedAt) || toMillis(med.createdAt);
    if (updatedMs >= cutoffMs) {
      const rxKey = med.prescriptionId?.trim() || med.medicineId;
      if (rxKey) recentRxKeys.add(rxKey);
    }
  }

  return {
    totalAssignedPatients: patients.length,
    activePatients,
    totalActiveMedicines: activeMedicines.length,
    scheduledMedicines: scheduledMedicinesCount,
    recentlyUpdatedPrescriptions: recentRxKeys.size,
  };
}

/**
 * Determines whether an active medicine has passed its prescribed end date
 * and can safely be marked completed automatically (i.e., neither the medicine
 * nor any of its schedules requires pharmacist review).
 */
export function shouldAutoCompleteMedicine(
  medicine,
  medicineSchedules = [],
  todayIso = getTodayIsoDate()
) {
  if (!medicine || medicine.status !== 'active') return false;
  if (!medicine.endDate || !DATE_RE.test(medicine.endDate)) return false;
  if (medicine.endDate >= todayIso) return false;
  if (medicine.requiresPharmacistReview) return false;

  const hasScheduleReviewFlag = medicineSchedules.some(
    (s) =>
      s.medicineId === (medicine.docId || medicine.medicineId) &&
      (s.status === 'active' || s.status === 'paused') &&
      Boolean(s.requiresPharmacistReview)
  );
  if (hasScheduleReviewFlag) return false;

  return true;
}

/**
 * Returns true when an active medicine's end date has passed but automatic completion
 * is held because pharmacist review is required.
 */
export function isMedicineReviewDue(
  medicine,
  medicineSchedules = [],
  todayIso = getTodayIsoDate()
) {
  if (!medicine || medicine.status !== 'active') return false;
  if (!medicine.endDate || !DATE_RE.test(medicine.endDate)) return false;
  if (medicine.endDate >= todayIso) return false;
  return !shouldAutoCompleteMedicine(medicine, medicineSchedules, todayIso);
}

export function computeMedicineOverviewStats(
  medicines = [],
  schedules = [],
  todayIso = getTodayIsoDate()
) {
  let active = 0;
  let completed = 0;
  let discontinued = 0;
  let reviewRequired = 0;

  for (const med of medicines) {
    if (med.status === 'completed') {
      completed += 1;
    } else if (med.status === 'discontinued') {
      discontinued += 1;
    } else {
      active += 1;
      if (isMedicineReviewDue(med, schedules, todayIso)) {
        reviewRequired += 1;
      }
    }
  }

  return {
    total: medicines.length,
    active,
    completed,
    discontinued,
    reviewRequired,
  };
}

export function formatFrequencyLabel(record) {
  if (!record) return '—';
  if (record.frequency === 'Custom' && record.customFrequency) {
    return `Custom: ${record.customFrequency}`;
  }
  return record.frequency || '—';
}
