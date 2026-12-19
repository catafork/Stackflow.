import crypto from 'node:crypto';
import { sanitizeText } from './validation.js';

export const MEDICINE_STATUSES = ['active', 'completed', 'discontinued'];
export const SCHEDULE_STATUSES = ['active', 'paused', 'completed', 'discontinued'];
export const AUDIT_ACTION_TYPES = [
  'medicine_created',
  'medicine_updated',
  'schedule_created',
  'schedule_updated',
  'schedule_paused',
  'schedule_discontinued',
  'medicine_completed',
  'medicine_discontinued',
];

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

export const DAYS_OF_WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function generateMedicineId() {
  const year = new Date().getFullYear();
  const suffix = crypto.randomBytes(4).toString('hex').slice(0, 6).toUpperCase();
  return `MED-${year}-${suffix}`;
}

export function generateScheduleId() {
  const year = new Date().getFullYear();
  const suffix = crypto.randomBytes(4).toString('hex').slice(0, 6).toUpperCase();
  return `SCH-${year}-${suffix}`;
}

export function generateAuditLogId() {
  const suffix = crypto.randomBytes(5).toString('hex').toUpperCase();
  return `LOG-${Date.now().toString(36).toUpperCase()}-${suffix}`;
}

export function normalizeTimes(times) {
  if (!Array.isArray(times)) return [];
  const cleaned = times
    .map((t) => sanitizeText(String(t ?? ''), 10))
    .filter((t) => TIME_RE.test(t));
  return [...new Set(cleaned)].sort();
}

export function normalizeDaysOfWeek(days) {
  if (!Array.isArray(days)) return [];
  const valid = days.filter((d) => DAYS_OF_WEEK.includes(d));
  return DAYS_OF_WEEK.filter((d) => valid.includes(d));
}

export function validateMedicinePayload(payload, { isUpdate = false } = {}) {
  const errors = {};
  const patientId = sanitizeText(payload?.patientId, 80);
  const medicineName = sanitizeText(payload?.medicineName, 140);
  const genericName = sanitizeText(payload?.genericName, 140);
  const description = sanitizeText(payload?.description, 500);
  const strength = sanitizeText(payload?.strength, 80);
  const dosageInstructions = sanitizeText(payload?.dosageInstructions, 300);
  const administrationRoute = sanitizeText(payload?.administrationRoute, 60);
  const frequency = sanitizeText(payload?.frequency, 80);
  const customFrequency =
    frequency === 'Custom' ? sanitizeText(payload?.customFrequency, 140) : '';
  const administrationTimes = normalizeTimes(payload?.administrationTimes || []);
  const startDate = sanitizeText(payload?.startDate, 20);
  const endDate = sanitizeText(payload?.endDate, 20);
  const specialInstructions = sanitizeText(payload?.specialInstructions, 400);
  const requiresPharmacistReview = Boolean(payload?.requiresPharmacistReview);
  const prescriptionId = sanitizeText(payload?.prescriptionId, 80);
  const status = sanitizeText(payload?.status || 'active', 30);

  const prescribingInfoRaw = payload?.prescribingInformation || {};
  const prescribingInformation = {
    prescriberName: sanitizeText(prescribingInfoRaw.prescriberName, 120),
    clinicName: sanitizeText(prescribingInfoRaw.clinicName, 140),
    prescriptionDate: sanitizeText(prescribingInfoRaw.prescriptionDate, 20),
    verifiedByPharmacist: Boolean(prescribingInfoRaw.verifiedByPharmacist),
    notes: sanitizeText(prescribingInfoRaw.notes, 300),
  };

  if (!isUpdate && patientId.length < 4) {
    errors.patientId = 'Associated patient is required.';
  }
  if (medicineName.length < 2) {
    errors.medicineName = 'Medicine name must be at least 2 characters.';
  }
  if (strength.length < 1) {
    errors.strength = 'Medicine strength is required (e.g., 500 mg).';
  }
  if (dosageInstructions.length < 2) {
    errors.dosageInstructions = 'Verified dosage instructions are required.';
  }
  if (!administrationRoute) {
    errors.administrationRoute = 'Route of administration is required.';
  }
  if (!frequency) {
    errors.frequency = 'Prescribed frequency is required.';
  }
  if (frequency === 'Custom' && customFrequency.length < 2) {
    errors.customFrequency = 'Describe the prescribed custom frequency.';
  }
  if (!DATE_RE.test(startDate)) {
    errors.startDate = 'Valid start date (YYYY-MM-DD) is required.';
  }
  if (endDate) {
    if (!DATE_RE.test(endDate)) {
      errors.endDate = 'End date must use YYYY-MM-DD format.';
    } else if (DATE_RE.test(startDate) && endDate < startDate) {
      errors.endDate = 'End date cannot be earlier than start date.';
    }
  }
  if (!MEDICINE_STATUSES.includes(status)) {
    errors.status = 'Status must be active, completed, or discontinued.';
  }
  if (!isUpdate && !prescribingInformation.verifiedByPharmacist) {
    errors.verifiedByPharmacist =
      'Pharmacist must confirm details match a verified prescription or clinical instruction.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    sanitized: {
      patientId,
      medicineName,
      genericName,
      description,
      strength,
      dosageInstructions,
      administrationRoute,
      frequency,
      customFrequency,
      administrationTimes,
      startDate,
      endDate,
      specialInstructions,
      requiresPharmacistReview,
      prescribingInformation,
      prescriptionId,
      status,
    },
  };
}

export function shouldAutoCompleteMedicine(
  medicine,
  schedules = [],
  todayIso = new Date().toISOString().slice(0, 10)
) {
  if (!medicine || medicine.status !== 'active') return false;
  if (!medicine.endDate || !DATE_RE.test(medicine.endDate)) return false;
  if (medicine.endDate >= todayIso) return false;
  if (medicine.requiresPharmacistReview) return false;
  const heldBySchedule = schedules.some(
    (s) =>
      s.medicineId === medicine.medicineId &&
      (s.status === 'active' || s.status === 'paused') &&
      Boolean(s.requiresPharmacistReview)
  );
  return !heldBySchedule;
}

export function validateSchedulePayload(payload, medicine = null) {
  const errors = {};
  const frequency = sanitizeText(payload?.frequency || medicine?.frequency, 80);
  const customFrequency =
    frequency === 'Custom'
      ? sanitizeText(payload?.customFrequency || medicine?.customFrequency, 140)
      : '';
  const scheduledTimes = normalizeTimes(payload?.scheduledTimes);
  const daysOfWeek = normalizeDaysOfWeek(payload?.daysOfWeek);
  const startDate = sanitizeText(payload?.startDate || medicine?.startDate, 20);
  const endDate = sanitizeText(payload?.endDate ?? medicine?.endDate ?? '', 20);
  const dosageInstructions = sanitizeText(
    payload?.dosageInstructions || medicine?.dosageInstructions,
    300
  );
  const instructions = sanitizeText(payload?.instructions, 400);
  const timezone = sanitizeText(payload?.timezone, 80) || 'UTC';
  const requiresPharmacistReview = Boolean(payload?.requiresPharmacistReview);
  const status = sanitizeText(payload?.status || 'active', 30);

  if (!frequency) {
    errors.frequency = 'Schedule frequency is required.';
  }
  if (scheduledTimes.length === 0) {
    errors.scheduledTimes = 'At least one valid 24-hour reminder time (HH:MM) is required.';
  }
  if (scheduledTimes.length > 12) {
    errors.scheduledTimes = 'A maximum of 12 daily times is allowed per schedule.';
  }
  if (!DATE_RE.test(startDate)) {
    errors.startDate = 'Valid schedule start date (YYYY-MM-DD) is required.';
  }
  if (endDate) {
    if (!DATE_RE.test(endDate)) {
      errors.endDate = 'Valid schedule end date (YYYY-MM-DD) is required.';
    } else if (DATE_RE.test(startDate) && endDate < startDate) {
      errors.endDate = 'Schedule end date cannot be earlier than start date.';
    }
  }

  // Strictly enforce schedule dates remain within the medicine's prescribed treatment period
  if (medicine) {
    if (medicine.startDate && DATE_RE.test(startDate) && startDate < medicine.startDate) {
      errors.startDate = `Schedule start date cannot be before medicine start date (${medicine.startDate}).`;
    }
    if (medicine.endDate) {
      if (!endDate) {
        errors.endDate = `Schedule end date is required and cannot exceed ${medicine.endDate}.`;
      } else if (DATE_RE.test(endDate) && endDate > medicine.endDate) {
        errors.endDate = `Schedule end date cannot exceed prescribed treatment end date (${medicine.endDate}).`;
      }
    }
  }

  if (frequency === 'Specific days' && daysOfWeek.length === 0) {
    errors.daysOfWeek = 'Select at least one day of the week for specific-day schedules.';
  }

  if (frequency === 'Custom' && customFrequency.length < 2) {
    errors.customFrequency = 'Describe the prescribed custom schedule frequency.';
  }

  if (!SCHEDULE_STATUSES.includes(status)) {
    errors.status = 'Invalid schedule status.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    sanitized: {
      frequency,
      customFrequency,
      scheduledTimes,
      daysOfWeek,
      startDate,
      endDate,
      dosageInstructions,
      instructions,
      timezone,
      requiresPharmacistReview,
      status,
    },
  };
}

export function hasDuplicateActiveSchedule(existingSchedules, candidate, excludeScheduleId = null) {
  const candidateTimesKey = normalizeTimes(candidate.scheduledTimes).join(',');
  const candidateDaysKey = normalizeDaysOfWeek(candidate.daysOfWeek).join(',');

  return existingSchedules.some((sch) => {
    if (excludeScheduleId && sch.scheduleId === excludeScheduleId) return false;
    if (sch.status !== 'active' && sch.status !== 'paused') return false;

    const timesKey = normalizeTimes(sch.scheduledTimes).join(',');
    const daysKey = normalizeDaysOfWeek(sch.daysOfWeek).join(',');
    if (timesKey !== candidateTimesKey || daysKey !== candidateDaysKey) return false;

    // Check overlapping date windows
    const existingEnd = sch.endDate || '9999-12-31';
    const candidateEnd = candidate.endDate || '9999-12-31';
    return sch.startDate <= candidateEnd && candidate.startDate <= existingEnd;
  });
}
