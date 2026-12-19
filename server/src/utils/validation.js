export const PROFILE_TAGS = ['patient', 'family_member', 'pharmacist'];
export const PUBLIC_REGISTER_ROLES = PROFILE_TAGS;
export const PHARMACIST_REVIEW_STATUSES = ['approved', 'rejected', 'suspended', 'pending'];
export const USER_ACCOUNT_STATUSES = ['active', 'suspended'];

export const PERMISSION_KEYS = [
  'viewBasicInfo',
  'viewEmergencyContact',
  'viewMedicines',
  'viewMedicineSchedules',
  'viewReminderStatuses',
  'viewReminderHistory',
  'viewAdherenceStats',
  'viewPrescriptions',
  'viewRefillInfo',
  'receiveCareUpdates',
  'sendMessages',
  'editMedicines',
  'managePrescriptions',
  'editProfile',
  'recordReminders',
  'manageRefills',
  'exportReports',
  'viewMedicalReports',
  'uploadMedicalReports',
];

export const EMPTY_PERMISSIONS = {
  viewBasicInfo: false,
  viewEmergencyContact: false,
  viewMedicines: false,
  viewMedicineSchedules: false,
  viewReminderStatuses: false,
  viewReminderHistory: false,
  viewAdherenceStats: false,
  viewPrescriptions: false,
  viewRefillInfo: false,
  receiveCareUpdates: false,
  sendMessages: false,
  editMedicines: false,
  managePrescriptions: false,
  editProfile: false,
  recordReminders: false,
  manageRefills: false,
  exportReports: false,
  viewMedicalReports: false,
  uploadMedicalReports: false,
};

export function sanitizeText(value, maxLength = 200) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLength);
}

export function isValidEmail(email) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function isValidPhone(phone) {
  if (typeof phone !== 'string') return false;
  const digits = phone.replace(/[\s\-()+]/g, '');
  return digits.length >= 7 && digits.length <= 15 && /^\d+$/.test(digits);
}

export function sanitizePermissions(raw) {
  const result = { ...EMPTY_PERMISSIONS };
  if (!raw || typeof raw !== 'object') return result;
  for (const key of PERMISSION_KEYS) {
    result[key] = Boolean(raw[key]);
  }
  return result;
}

export function validateOnboardingPayload(payload) {
  const errors = {};
  const fullName = sanitizeText(payload?.fullName, 120);
  const phoneNumber = sanitizeText(payload?.phoneNumber, 30);
  const profileTag = payload?.profileTag || payload?.role || 'patient';

  if (fullName.length < 2) {
    errors.fullName = 'Full name must be at least 2 characters.';
  }
  if (!isValidPhone(phoneNumber)) {
    errors.phoneNumber = 'Please provide a valid phone number (7 to 15 digits).';
  }
  if (!PROFILE_TAGS.includes(profileTag)) {
    errors.role = 'Profile tag must be patient, family_member, or pharmacist.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

/**
 * Editable user profile updates.
 * Users can freely update their editable profileTag (Patient / Family Member / Pharmacist)
 * because tags are display labels only and never grant privileges.
 * Administrative accountStatus and userId remain stripped.
 */
export function pickAllowedProfileUpdates(body) {
  const updates = {};

  if (typeof body?.fullName === 'string' && sanitizeText(body.fullName, 120).length >= 2) {
    updates.fullName = sanitizeText(body.fullName, 120);
  }
  if (typeof body?.username === 'string') {
    const cleanUser = sanitizeText(body.username, 32);
    if (!cleanUser || /^[a-zA-Z0-9._-]{3,32}$/.test(cleanUser)) {
      updates.username = cleanUser;
    }
  }
  if (typeof body?.phoneNumber === 'string' && isValidPhone(body.phoneNumber)) {
    updates.phoneNumber = sanitizeText(body.phoneNumber, 30);
  }
  if (typeof body?.profileImage === 'string') {
    updates.profileImage = sanitizeText(body.profileImage, 500);
  }

  const incomingTag = body?.profileTag ?? body?.role;
  if (typeof incomingTag === 'string' && PROFILE_TAGS.includes(incomingTag)) {
    updates.profileTag = incomingTag;
    updates.role = incomingTag;
  }

  if (typeof body?.dateOfBirth === 'string') {
    updates.dateOfBirth = sanitizeText(body.dateOfBirth, 20);
  }
  if (typeof body?.emergencyContact === 'string') {
    updates.emergencyContact = sanitizeText(body.emergencyContact, 120);
  }
  if (typeof body?.address === 'string') {
    updates.address = sanitizeText(body.address, 250);
  }
  if (typeof body?.relationship === 'string') {
    updates.relationship = sanitizeText(body.relationship, 60);
  }
  if (typeof body?.pharmacyName === 'string') {
    updates.pharmacyName = sanitizeText(body.pharmacyName, 140);
  }
  if (body?.professionalInformation && typeof body.professionalInformation === 'object') {
    updates.professionalInformation = {
      licenseNumber: sanitizeText(body.professionalInformation.licenseNumber, 80),
      specialization: sanitizeText(body.professionalInformation.specialization, 120),
      pharmacyAddress: sanitizeText(body.professionalInformation.pharmacyAddress, 250),
      pharmacyPhone: sanitizeText(body.professionalInformation.pharmacyPhone, 30),
      yearsOfExperience: sanitizeText(String(body.professionalInformation.yearsOfExperience ?? ''), 20),
      notes: sanitizeText(body.professionalInformation.notes, 400),
    };
  }

  return updates;
}
