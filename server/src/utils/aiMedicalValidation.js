import crypto from 'node:crypto';

export const MEDICAL_REPORT_CATEGORIES = [
  'Blood Test',
  'CBC',
  'Diabetes Report',
  'Kidney Function Test',
  'Liver Function Test',
  'Lipid Profile',
  'X-Ray',
  'Ultrasound',
  'MRI',
  'CT Scan',
  'Prescription',
  'Other Medical Documents',
];

export const ALLOWED_REPORT_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
]);

export const ALLOWED_MEDICINE_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
]);

export const MAX_MEDICAL_REPORT_BYTES = 15 * 1024 * 1024;
export const MAX_MEDICINE_IMAGE_BYTES = 10 * 1024 * 1024;

export const ALLOWED_ADMINISTRATION_ROUTES = new Set([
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
]);

export const ALLOWED_FREQUENCIES = new Set([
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
]);

export const MEDICAL_DISCLAIMER_TEXT =
  'Informational summary only. Extracted text and AI explanations are provided for convenience and may contain OCR inaccuracies. This is not a medical diagnosis, prescription, or treatment recommendation. Always verify results with the original document and consult a qualified healthcare professional.';

export const MEDICINE_EXTRACTION_DISCLAIMER =
  'AI extraction assists with data entry only. Verify every field against your original prescription or pharmacist label before saving. Never rely on unverified AI output for medication dosing.';

const TIME_24H_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function cleanStr(val, maxLen = 400) {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function cleanStrArray(val, maxItems = 25, maxLen = 300) {
  if (!Array.isArray(val)) return [];
  return val
    .map((item) => cleanStr(typeof item === 'string' ? item : String(item ?? ''), maxLen))
    .filter(Boolean)
    .slice(0, maxItems);
}

export function generateMedicalReportId() {
  return `REP-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

export function generateProcessingId() {
  return `PRC-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

export function generateExtractionId() {
  return `AIX-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

export function validateBase64Document({ base64Data, mimeType, kind = 'report' }) {
  const allowed = kind === 'medicine' ? ALLOWED_MEDICINE_IMAGE_MIME_TYPES : ALLOWED_REPORT_MIME_TYPES;
  const maxBytes = kind === 'medicine' ? MAX_MEDICINE_IMAGE_BYTES : MAX_MEDICAL_REPORT_BYTES;

  const cleanMime = String(mimeType || '').trim().toLowerCase();
  if (!allowed.has(cleanMime)) {
    return {
      valid: false,
      error:
        kind === 'medicine'
          ? 'Unsupported image format. Upload JPG, JPEG, or PNG images.'
          : 'Unsupported document format. Upload PDF, JPG, JPEG, or PNG files.',
    };
  }

  if (typeof base64Data !== 'string' || base64Data.trim().length < 20) {
    return { valid: false, error: 'Document content is empty or invalid.' };
  }

  // Strip optional data URI prefix safely
  const rawBase64 = base64Data.includes(',') ? base64Data.split(',').pop().trim() : base64Data.trim();
  const estimatedBytes = Math.floor((rawBase64.length * 3) / 4);
  if (estimatedBytes > maxBytes) {
    return {
      valid: false,
      error: `File exceeds the maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB).`,
    };
  }

  return {
    valid: true,
    cleanMime: cleanMime === 'image/jpg' ? 'image/jpeg' : cleanMime,
    cleanBase64: rawBase64,
    estimatedBytes,
  };
}

/**
 * Validates and normalizes Gemini's structured medical report OCR + summary response.
 * Never fabricates missing values, preserves original units & reference ranges verbatim,
 * separates extracted facts from simple explanations, and flags uncertain OCR sections.
 */
export function validateAndNormalizeMedicalReportResult(raw = {}, fallbackMeta = {}) {
  const info = raw?.reportInfo || {};
  const extractedText = cleanStr(raw?.extractedText || '', 60000);
  const uncertainSections = cleanStrArray(raw?.uncertainSections, 20, 260);

  const rawTests = Array.isArray(raw?.testResults) ? raw.testResults : [];
  const testResults = rawTests
    .slice(0, 120)
    .map((item) => {
      const testName = cleanStr(item?.testName, 140);
      const result = cleanStr(
        item?.result !== undefined && item?.result !== null ? String(item.result) : '',
        80
      );
      if (!testName && !result) return null;
      const statusRaw = cleanStr(item?.status, 40).toLowerCase();
      let status = 'not_specified';
      if (['normal', 'within range', 'negative'].includes(statusRaw)) status = 'normal';
      else if (['high', 'elevated', 'above range'].includes(statusRaw)) status = 'high';
      else if (['low', 'below range', 'decreased'].includes(statusRaw)) status = 'low';
      else if (['abnormal', 'positive', 'borderline', 'critical'].includes(statusRaw)) {
        status = statusRaw;
      }

      const confRaw = cleanStr(item?.confidence, 30).toLowerCase();
      const confidence =
        confRaw === 'needs_verification' || confRaw === 'uncertain' || confRaw === 'low'
          ? 'needs_verification'
          : 'extracted';

      return {
        testName,
        result,
        unit: cleanStr(item?.unit, 40),
        referenceRange: cleanStr(item?.referenceRange, 80),
        status,
        confidence,
      };
    })
    .filter(Boolean);

  const hasUncertainTest = testResults.some((t) => t.confidence === 'needs_verification');
  const needsVerification = Boolean(
    raw?.needsVerification || uncertainSections.length > 0 || hasUncertainTest || !extractedText
  );

  const aiSummary = {
    reportInfo: {
      title: cleanStr(info.title || fallbackMeta.title || '', 160),
      patientName: cleanStr(info.patientName || '', 120),
      reportDate: cleanStr(info.reportDate || fallbackMeta.reportDate || '', 40),
      facilityName: cleanStr(info.facilityName || '', 160),
    },
    mainFindings: cleanStrArray(raw?.mainFindings, 20, 320),
    testResults,
    importantObservations: cleanStrArray(raw?.importantObservations, 20, 320),
    simpleExplanation: cleanStr(raw?.simpleExplanation || '', 2500),
    doctorFollowUp: cleanStrArray(raw?.doctorFollowUp, 15, 280),
    uncertainSections,
    disclaimer: MEDICAL_DISCLAIMER_TEXT,
  };

  return {
    extractedText,
    aiSummary,
    needsVerification,
    processingStatus: needsVerification ? 'needs_verification' : 'completed',
  };
}

const VALID_FIELD_STATUSES = new Set(['extracted', 'needs_verification', 'not_found']);

const MEDICINE_FIELD_KEYS = [
  'medicineName',
  'genericName',
  'brandName',
  'strength',
  'dosageForm',
  'administrationRoute',
  'manufacturer',
  'dosageInstructions',
  'frequency',
  'customFrequency',
  'administrationTimes',
  'durationText',
  'startDate',
  'endDate',
  'foodInstruction',
  'specialInstructions',
  'prescriberName',
  'clinicName',
  'prescriptionDate',
];

function normalizeFieldStatus(rawStatus, hasValue) {
  const s = cleanStr(rawStatus, 30).toLowerCase();
  if (!hasValue) return 'not_found';
  if (VALID_FIELD_STATUSES.has(s)) return s;
  return 'needs_verification';
}

/**
 * Validates and normalizes Gemini's medicine package / prescription extraction.
 * Programmatically enforces Smart Extraction Rules:
 * - Never invents frequency, duration, or administration times from a medicine package/label.
 * - Leaves missing/unclear fields blank with status `'not_found'`.
 * - Flags uncertain handwriting or ambiguous fields as `'needs_verification'`.
 */
export function validateAndNormalizeMedicineExtraction(raw = {}) {
  const srcRaw = cleanStr(raw?.sourceType, 40).toLowerCase();
  const sourceType =
    srcRaw === 'prescription'
      ? 'prescription'
      : srcRaw === 'medicine_package' || srcRaw === 'package' || srcRaw === 'label'
        ? 'medicine_package'
        : 'unknown';

  const rf = raw?.extractedFields || {};
  const rs = raw?.fieldVerificationStatus || {};

  const rawRoute = cleanStr(rf.administrationRoute, 40);
  const administrationRoute = ALLOWED_ADMINISTRATION_ROUTES.has(rawRoute) ? rawRoute : '';

  const rawFreq = cleanStr(rf.frequency, 40);
  const frequency = ALLOWED_FREQUENCIES.has(rawFreq) ? rawFreq : '';

  const rawTimes = Array.isArray(rf.administrationTimes) ? rf.administrationTimes : [];
  const validTimes = [...new Set(rawTimes.map((t) => cleanStr(t, 10)).filter((t) => TIME_24H_RE.test(t)))].slice(0, 12);

  const rawStart = cleanStr(rf.startDate, 20);
  const rawEnd = cleanStr(rf.endDate, 20);
  const rawRxDate = cleanStr(rf.prescriptionDate, 20);

  const extractedFields = {
    medicineName: cleanStr(rf.medicineName, 140),
    genericName: cleanStr(rf.genericName, 140),
    brandName: cleanStr(rf.brandName, 140),
    strength: cleanStr(rf.strength, 80),
    dosageForm: cleanStr(rf.dosageForm, 60),
    administrationRoute,
    manufacturer: cleanStr(rf.manufacturer, 140),
    dosageInstructions: cleanStr(rf.dosageInstructions, 240),
    frequency,
    customFrequency: cleanStr(rf.customFrequency, 140),
    administrationTimes: validTimes,
    durationText: cleanStr(rf.durationText, 100),
    startDate: ISO_DATE_RE.test(rawStart) ? rawStart : '',
    endDate: ISO_DATE_RE.test(rawEnd) ? rawEnd : '',
    foodInstruction: cleanStr(rf.foodInstruction, 100),
    specialInstructions: cleanStr(rf.specialInstructions, 400),
    prescriberName: cleanStr(rf.prescriberName, 120),
    clinicName: cleanStr(rf.clinicName, 160),
    prescriptionDate: ISO_DATE_RE.test(rawRxDate) ? rawRxDate : '',
  };

  const warnings = cleanStrArray(raw?.warnings, 15, 260);

  // CRITICAL SMART EXTRACTION RULE:
  // A Medicine Package / Box / Strip does NOT prescribe the patient's personal schedule.
  // Clear schedule/prescription-only fields unless explicitly printed as a patient prescription label.
  if (sourceType === 'medicine_package') {
    const hadSuppressedSchedule =
      Boolean(extractedFields.frequency) ||
      extractedFields.administrationTimes.length > 0 ||
      Boolean(extractedFields.durationText) ||
      Boolean(extractedFields.startDate) ||
      Boolean(extractedFields.endDate);

    extractedFields.frequency = '';
    extractedFields.customFrequency = '';
    extractedFields.administrationTimes = [];
    extractedFields.durationText = '';
    extractedFields.startDate = '';
    extractedFields.endDate = '';
    extractedFields.prescriberName = '';
    extractedFields.clinicName = '';
    extractedFields.prescriptionDate = '';

    if (hadSuppressedSchedule) {
      warnings.push(
        'This image appears to be a medicine package/label rather than a personal prescription. Enter your prescribed dosage, frequency, and duration manually from your doctor or pharmacist instructions.'
      );
    }
  }

  const fieldVerificationStatus = {};
  for (const key of MEDICINE_FIELD_KEYS) {
    const val = extractedFields[key];
    const hasVal = Array.isArray(val) ? val.length > 0 : Boolean(val);
    fieldVerificationStatus[key] = normalizeFieldStatus(rs[key], hasVal);
  }

  const extractedCount = Object.values(fieldVerificationStatus).filter((s) => s === 'extracted').length;
  const uncertainCount = Object.values(fieldVerificationStatus).filter(
    (s) => s === 'needs_verification'
  ).length;

  const processingStatus =
    extractedCount === 0 && uncertainCount === 0
      ? 'needs_verification'
      : uncertainCount > 0 || sourceType !== 'prescription' || !extractedFields.frequency
        ? 'needs_verification'
        : 'completed';

  return {
    sourceType,
    rawText: cleanStr(raw?.rawText || '', 12000),
    extractedFields,
    fieldVerificationStatus,
    warnings: [...new Set(warnings)],
    disclaimer: MEDICINE_EXTRACTION_DISCLAIMER,
    processingStatus,
  };
}
