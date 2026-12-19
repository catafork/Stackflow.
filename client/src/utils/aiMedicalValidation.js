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

export const MAX_MEDICAL_REPORT_BYTES = 15 * 1024 * 1024;
export const MAX_MEDICINE_IMAGE_BYTES = 10 * 1024 * 1024;

export const ALLOWED_REPORT_MIME_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
];

export const ALLOWED_MEDICINE_IMAGE_MIME_TYPES = ['image/jpeg', 'image/jpg', 'image/png'];

export const PROCESSING_STATUS_META = {
  uploaded: { label: 'Uploaded', badgeClass: 'badge-info' },
  image_uploaded: { label: 'Image Uploaded', badgeClass: 'badge-info' },
  processing: { label: 'Processing with AI...', badgeClass: 'badge-warning' },
  completed: { label: 'Completed', badgeClass: 'badge-success' },
  needs_verification: { label: 'Needs Verification', badgeClass: 'badge-warning' },
  failed: { label: 'Processing Failed', badgeClass: 'badge-danger' },
};

export const FIELD_STATUS_META = {
  extracted: { label: 'Extracted', badgeClass: 'badge-success' },
  needs_verification: { label: 'Needs Verification', badgeClass: 'badge-warning' },
  not_found: { label: 'Not Found', badgeClass: 'badge-neutral' },
};

export const MEDICINE_FIELD_LABELS = {
  medicineName: 'Medicine Name',
  genericName: 'Generic Name',
  brandName: 'Brand Name',
  strength: 'Strength',
  dosageForm: 'Dosage Form',
  administrationRoute: 'Route of Administration',
  manufacturer: 'Manufacturer',
  dosageInstructions: 'Prescribed Dosage',
  frequency: 'Frequency',
  customFrequency: 'Custom Frequency',
  administrationTimes: 'Administration Times',
  durationText: 'Duration',
  startDate: 'Start Date',
  endDate: 'End Date',
  foodInstruction: 'Food Instruction',
  specialInstructions: 'Additional Instructions',
  prescriberName: 'Prescriber Name',
  clinicName: 'Clinic / Hospital',
  prescriptionDate: 'Prescription Date',
};

export function validateMedicalReportFile(file) {
  if (!file) return 'Please select a medical report file (PDF, JPG, JPEG, or PNG).';
  const type = String(file.type || '').toLowerCase();
  if (!ALLOWED_REPORT_MIME_TYPES.includes(type)) {
    return 'Unsupported file type. Please upload a PDF, JPG, JPEG, or PNG document.';
  }
  if (file.size > MAX_MEDICAL_REPORT_BYTES) {
    return 'File is too large. Maximum allowed size for medical reports is 15 MB.';
  }
  return '';
}

export function validateMedicineImageFile(file) {
  if (!file) return 'Please select or capture an image (JPG, JPEG, or PNG).';
  const type = String(file.type || '').toLowerCase();
  if (!ALLOWED_MEDICINE_IMAGE_MIME_TYPES.includes(type)) {
    return 'Unsupported image type. Please upload a JPG, JPEG, or PNG image.';
  }
  if (file.size > MAX_MEDICINE_IMAGE_BYTES) {
    return 'Image is too large. Maximum allowed size is 10 MB.';
  }
  return '';
}

export function generateClientId(prefix = 'REP') {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 6; i += 1) {
    suffix += chars[Math.floor(Math.random() * chars.length)];
  }
  return `${prefix}-${Date.now().toString(36).toUpperCase()}-${suffix}`;
}

export function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const base64 = result.includes(',') ? result.split(',').pop() : result;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Could not read the selected file.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Maps an AI medicine extraction result to `MedicineForm` fields WITHOUT inventing
 * missing instructions. Missing fields remain blank so the user verifies & enters them.
 */
export function mapExtractionToMedicineFormPrefill(extraction) {
  const ef = extraction?.extractedFields || {};
  const fs = extraction?.fieldVerificationStatus || {};

  const instructionParts = [];
  if (ef.foodInstruction) instructionParts.push(ef.foodInstruction);
  if (ef.durationText) instructionParts.push(`Duration: ${ef.durationText}`);
  if (ef.specialInstructions) instructionParts.push(ef.specialInstructions);

  const descParts = [];
  if (ef.brandName && ef.brandName !== ef.medicineName) {
    descParts.push(`Brand: ${ef.brandName}`);
  }
  if (ef.dosageForm) descParts.push(`Form: ${ef.dosageForm}`);
  if (ef.manufacturer) descParts.push(`Manufacturer: ${ef.manufacturer}`);

  return {
    extractionId: extraction?.extractionId || '',
    sourceType: extraction?.sourceType || 'unknown',
    imageStoragePath: extraction?.imageStoragePath || '',
    fieldVerificationStatus: fs,
    warnings: extraction?.warnings || [],
    values: {
      medicineName: ef.medicineName || ef.brandName || '',
      genericName: ef.genericName || '',
      description: descParts.join(' · '),
      strength: ef.strength || '',
      dosageInstructions: ef.dosageInstructions || '',
      administrationRoute: ef.administrationRoute || 'Oral',
      frequency: ef.frequency || '',
      customFrequency: ef.customFrequency || '',
      administrationTimes: Array.isArray(ef.administrationTimes)
        ? [...ef.administrationTimes]
        : [],
      startDate: ef.startDate || '',
      endDate: ef.endDate || '',
      specialInstructions: instructionParts.join(' · '),
      prescriberName: ef.prescriberName || '',
      clinicName: ef.clinicName || '',
      prescriptionDate: ef.prescriptionDate || '',
    },
  };
}

function parseNumericValue(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  const match = String(raw || '')
    .trim()
    .replace(/,/g, '')
    .match(/^-?\d+(\.\d+)?$/);
  return match ? Number(match[0]) : null;
}

/**
 * Builds a chronological comparison of extracted lab test values across multiple reports.
 * Strictly checks unit & reference range compatibility: NEVER implies a numeric trend
 * when units or reference ranges differ across reports.
 */
export function buildComparableLabHistory(reports = []) {
  const byTestKey = new Map();

  const sortedReports = [...reports].sort((a, b) =>
    String(a.reportDate || '').localeCompare(String(b.reportDate || ''))
  );

  for (const report of sortedReports) {
    const tests = report?.aiSummary?.testResults;
    if (!Array.isArray(tests) || tests.length === 0) continue;

    for (const test of tests) {
      const name = String(test?.testName || '').trim();
      if (!name) continue;
      const key = name.toLowerCase().replace(/\s+/g, ' ');
      if (!byTestKey.has(key)) {
        byTestKey.set(key, {
          testName: name,
          entries: [],
        });
      }
      byTestKey.get(key).entries.push({
        reportId: report.reportId || report.id,
        reportTitle: report.title || 'Medical Report',
        reportDate: report.reportDate || 'Unknown Date',
        result: String(test.result || ''),
        numericResult: parseNumericValue(test.result),
        unit: String(test.unit || '').trim(),
        referenceRange: String(test.referenceRange || '').trim(),
        status: test.status || 'not_specified',
        confidence: test.confidence || 'extracted',
      });
    }
  }

  const comparisons = [];
  for (const group of byTestKey.values()) {
    if (group.entries.length < 2) continue;
    const distinctUnits = new Set(group.entries.map((e) => e.unit.toLowerCase()));
    const distinctRanges = new Set(
      group.entries.map((e) => e.referenceRange.toLowerCase()).filter(Boolean)
    );
    const allNumeric = group.entries.every((e) => e.numericResult !== null);
    const unitsCompatible = distinctUnits.size <= 1;
    const rangesCompatible = distinctRanges.size <= 1;
    const comparable = allNumeric && unitsCompatible && rangesCompatible;

    const first = group.entries[0];
    const latest = group.entries[group.entries.length - 1];
    const delta =
      comparable && first.numericResult !== null && latest.numericResult !== null
        ? Number((latest.numericResult - first.numericResult).toFixed(2))
        : null;

    comparisons.push({
      testName: group.testName,
      entries: group.entries,
      comparable,
      incompatibilityReason: !unitsCompatible
        ? 'Units differ across reports — values shown side by side without trend comparison.'
        : !rangesCompatible
          ? 'Reference ranges differ across laboratories — compare carefully with your clinician.'
          : !allNumeric
            ? 'Qualitative or non-numeric values — shown chronologically without numeric trend.'
            : '',
      delta,
      unit: unitsCompatible ? first.unit : '',
    });
  }

  return comparisons.sort((a, b) => b.entries.length - a.entries.length);
}
