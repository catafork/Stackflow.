import {
  ADMINISTRATION_ROUTES,
  FREQUENCY_OPTIONS,
  normalizeTimes,
} from './medicineValidation';

export const DOSAGE_FORMS = [
  'Tablet',
  'Capsule',
  'Syrup / Liquid',
  'Drops',
  'Injection',
  'Inhaler',
  'Cream / Ointment',
  'Powder / Sachet',
  'Patch',
  'Other',
];

export const FOOD_INSTRUCTIONS = [
  '',
  'Before food',
  'After food',
  'With food',
  'Empty stomach',
  'No specific food instruction',
];

export const SHARE_EXPIRY_OPTIONS = [
  { value: 24, label: '24 hours' },
  { value: 72, label: '3 days' },
  { value: 168, label: '7 days (Recommended)' },
  { value: 720, label: '30 days' },
];

export const MAX_MEDICINES_PER_LIST = 30;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SIX_DIGIT_RE = /^\d{6}$/;

export function createEmptyListMedicineItem() {
  return {
    itemId: `ITEM-${Date.now().toString(36).toUpperCase()}-${Math.random()
      .toString(36)
      .slice(2, 6)
      .toUpperCase()}`,
    medicineName: '',
    genericName: '',
    strength: '',
    dosageForm: 'Tablet',
    administrationRoute: 'Oral',
    dosageInstructions: '',
    frequency: '',
    customFrequency: '',
    administrationTimes: [],
    duration: '',
    startDate: '',
    endDate: '',
    foodInstruction: '',
    specialInstructions: '',
    description: '',
  };
}

/**
 * Sanitizes a single medicine item inside a pharmacist list WITHOUT inventing
 * missing dosage, frequency, duration, or administration times.
 */
export function sanitizePharmacistMedicineItem(raw = {}, fallbackIndex = 0) {
  const cleanRoute = ADMINISTRATION_ROUTES.includes(raw.administrationRoute)
    ? raw.administrationRoute
    : 'Oral';
  const cleanFreq =
    raw.frequency && FREQUENCY_OPTIONS.includes(raw.frequency) ? raw.frequency : '';
  const cleanForm = DOSAGE_FORMS.includes(raw.dosageForm) ? raw.dosageForm : '';
  const cleanFood = FOOD_INSTRUCTIONS.includes(raw.foodInstruction) ? raw.foodInstruction : '';
  const startDate = DATE_RE.test(String(raw.startDate || '').trim())
    ? String(raw.startDate).trim()
    : '';
  const endDate = DATE_RE.test(String(raw.endDate || '').trim())
    ? String(raw.endDate).trim()
    : '';

  return {
    itemId:
      String(raw.itemId || '').trim().slice(0, 64) ||
      `ITEM-${fallbackIndex + 1}-${Date.now().toString(36).toUpperCase()}`,
    medicineName: String(raw.medicineName || '').trim().slice(0, 120),
    genericName: String(raw.genericName || '').trim().slice(0, 120),
    strength: String(raw.strength || '').trim().slice(0, 80),
    dosageForm: cleanForm,
    administrationRoute: cleanRoute,
    dosageInstructions: String(raw.dosageInstructions || '').trim().slice(0, 240),
    frequency: cleanFreq,
    customFrequency:
      cleanFreq === 'Custom' ? String(raw.customFrequency || '').trim().slice(0, 120) : '',
    administrationTimes: normalizeTimes(raw.administrationTimes || []),
    duration: String(raw.duration || '').trim().slice(0, 80),
    startDate,
    endDate,
    foodInstruction: cleanFood,
    specialInstructions: String(raw.specialInstructions || '').trim().slice(0, 300),
    description: String(raw.description || '').trim().slice(0, 240),
  };
}

/**
 * Validates a medicine item before adding to a pharmacist list.
 * Does NOT force optional fields; only requires medicine name and valid dates if supplied.
 */
export function validatePharmacistMedicineItem(item = {}) {
  const errors = {};
  const name = String(item.medicineName || '').trim();
  if (name.length < 2) {
    errors.medicineName = 'Medicine name must be at least 2 characters.';
  }
  if (item.startDate && !DATE_RE.test(item.startDate)) {
    errors.startDate = 'Use a valid YYYY-MM-DD start date.';
  }
  if (item.endDate) {
    if (!DATE_RE.test(item.endDate)) {
      errors.endDate = 'Use a valid YYYY-MM-DD end date.';
    } else if (item.startDate && item.endDate < item.startDate) {
      errors.endDate = 'End date cannot be earlier than start date.';
    }
  }
  if (item.frequency === 'Custom' && String(item.customFrequency || '').trim().length < 2) {
    errors.customFrequency = 'Describe the custom frequency.';
  }
  return errors;
}

/**
 * Identifies missing or unclear clinical fields so both pharmacists and importing users
 * clearly see what needs verification (never invents missing values).
 */
export function getMedicineVerificationNotices(item = {}) {
  const missing = [];
  if (!String(item.strength || '').trim()) {
    missing.push({ field: 'strength', label: 'Strength not provided' });
  }
  if (!String(item.dosageInstructions || '').trim()) {
    missing.push({ field: 'dosageInstructions', label: 'Dosage instructions missing' });
  }
  if (!String(item.frequency || '').trim()) {
    missing.push({ field: 'frequency', label: 'Frequency not specified' });
  }
  if (!Array.isArray(item.administrationTimes) || item.administrationTimes.length === 0) {
    missing.push({ field: 'administrationTimes', label: 'Reminder times not set' });
  }
  if (!String(item.startDate || '').trim()) {
    missing.push({ field: 'startDate', label: 'Start date not set' });
  }
  if (!String(item.duration || '').trim() && !String(item.endDate || '').trim()) {
    missing.push({ field: 'duration', label: 'Duration / end date not specified' });
  }
  return missing;
}

/**
 * Checks whether a reviewed imported medicine is ready to save into the user's
 * existing `medicines` collection using Medi Reminder's existing rules.
 */
export function validateImportedMedicineBeforeSave(item = {}) {
  const errors = {};
  if (!String(item.medicineName || '').trim() || String(item.medicineName).trim().length < 2) {
    errors.medicineName = 'Medicine name is required.';
  }
  if (!String(item.strength || '').trim()) {
    errors.strength = 'Confirm medicine strength before adding (e.g., 500 mg).';
  }
  if (
    !String(item.dosageInstructions || '').trim() ||
    String(item.dosageInstructions).trim().length < 2
  ) {
    errors.dosageInstructions = 'Confirm dosage instructions before adding.';
  }
  if (!String(item.frequency || '').trim()) {
    errors.frequency = 'Confirm frequency before adding.';
  }
  if (item.frequency === 'Custom' && String(item.customFrequency || '').trim().length < 2) {
    errors.customFrequency = 'Enter the custom frequency description.';
  }
  if (!String(item.startDate || '').trim() || !DATE_RE.test(item.startDate)) {
    errors.startDate = 'Confirm treatment start date before adding.';
  }
  if (item.endDate) {
    if (!DATE_RE.test(item.endDate)) {
      errors.endDate = 'Invalid end date.';
    } else if (item.startDate && item.endDate < item.startDate) {
      errors.endDate = 'End date cannot be earlier than start date.';
    }
  }
  return errors;
}

/**
 * Builds a normalized duplicate-detection fingerprint so importing the same medicine
 * never creates accidental duplicate active medicines or overwrites existing records.
 */
export function buildMedicineDuplicateKey(med = {}) {
  const name = String(med.medicineName || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const strength = String(med.strength || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const dosage = String(med.dosageInstructions || '').trim().toLowerCase().replace(/\s+/g, ' ');
  return `${name}|${strength}|${dosage}`;
}

export function findDuplicateActiveMedicine(candidate, existingMedicines = []) {
  const candKey = buildMedicineDuplicateKey(candidate);
  const candName = String(candidate?.medicineName || '').trim().toLowerCase();
  const candStrength = String(candidate?.strength || '').trim().toLowerCase();
  if (!candName) return null;

  return (
    existingMedicines.find((existing) => {
      if (existing.status !== 'active') return false;
      if (buildMedicineDuplicateKey(existing) === candKey) return true;
      const exName = String(existing.medicineName || '').trim().toLowerCase();
      const exStrength = String(existing.strength || '').trim().toLowerCase();
      return Boolean(candStrength) && exName === candName && exStrength === candStrength;
    }) || null
  );
}

/**
 * Combines foodInstruction, duration, dosageForm, and specialInstructions cleanly
 * into the existing Medi Reminder medicine form values without inventing missing fields.
 */
export function buildExistingMedicinePayloadFromImport(item, patientId) {
  const noteParts = [];
  if (item.foodInstruction) noteParts.push(item.foodInstruction);
  if (item.duration) noteParts.push(`Duration: ${item.duration}`);
  if (item.specialInstructions) noteParts.push(item.specialInstructions);

  const descParts = [];
  if (item.dosageForm) descParts.push(item.dosageForm);
  if (item.description) descParts.push(item.description);

  return {
    patientId,
    medicineName: String(item.medicineName || '').trim(),
    genericName: String(item.genericName || '').trim(),
    description: descParts.join(' · '),
    strength: String(item.strength || '').trim(),
    dosageInstructions: String(item.dosageInstructions || '').trim(),
    administrationRoute: item.administrationRoute || 'Oral',
    frequency: item.frequency || '',
    customFrequency: item.frequency === 'Custom' ? String(item.customFrequency || '').trim() : '',
    administrationTimes: normalizeTimes(item.administrationTimes || []),
    startDate: item.startDate || '',
    endDate: item.endDate || '',
    specialInstructions: noteParts.join(' · '),
    requiresPharmacistReview: false,
    prescriptionId: '',
    prescriberName: '',
    clinicName: '',
    prescriptionDate: '',
    prescribingNotes: 'Imported from pharmacist list and confirmed by user.',
    verifiedByPharmacist: true,
  };
}

export function isValidSixDigitCode(code = '') {
  return SIX_DIGIT_RE.test(String(code || '').trim());
}

/**
 * Extracts either a secure QR `importToken` or a 6-digit access code from scanned QR text.
 * Supports full Medi Reminder URLs (`https://.../medicines?importToken=XXX`),
 * compact URI schemes (`medireminder://import?token=XXX`), or raw 6-digit codes.
 */
export function parseScannedQrPayload(rawText = '') {
  const cleaned = String(rawText || '').trim();
  if (!cleaned) return { type: 'invalid', value: '' };

  if (SIX_DIGIT_RE.test(cleaned)) {
    return { type: 'code', value: cleaned };
  }

  try {
    const url = new URL(cleaned);
    const token =
      url.searchParams.get('importToken') ||
      url.searchParams.get('token') ||
      '';
    if (token && /^[A-Za-z0-9_-]{16,128}$/.test(token)) {
      return { type: 'token', value: token };
    }
    const code = url.searchParams.get('code') || '';
    if (SIX_DIGIT_RE.test(code)) {
      return { type: 'code', value: code };
    }
  } catch {
    // Not a standard URL; check raw opaque token format
  }

  if (/^[A-Za-z0-9_-]{24,128}$/.test(cleaned)) {
    return { type: 'token', value: cleaned };
  }

  return { type: 'invalid', value: '' };
}
