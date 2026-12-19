import crypto from 'node:crypto';
import { isValidEmail, isValidPhone, sanitizeText } from './validation.js';

export const PATIENT_STATUSES = ['active', 'inactive'];
export const PATIENT_GENDERS = ['', 'female', 'male', 'non_binary', 'prefer_not_to_say', 'other'];

export function normalizePhone(phone = '') {
  return String(phone).replace(/[\s\-()+]/g, '');
}

export function generatePatientId() {
  const year = new Date().getFullYear();
  const suffix = crypto.randomBytes(4).toString('hex').slice(0, 6).toUpperCase();
  return `PAT-${year}-${suffix}`;
}

export function sanitizeEmergencyContact(raw) {
  if (!raw || typeof raw !== 'object') {
    return { name: '', phoneNumber: '', relationship: '' };
  }
  return {
    name: sanitizeText(raw.name, 120),
    phoneNumber: sanitizeText(raw.phoneNumber, 30),
    relationship: sanitizeText(raw.relationship, 60),
  };
}

export function validatePatientPayload(payload, { isUpdate = false } = {}) {
  const errors = {};
  const fullName = sanitizeText(payload?.fullName, 120);
  const dateOfBirth = sanitizeText(payload?.dateOfBirth, 20);
  const gender = sanitizeText(payload?.gender, 40);
  const phoneNumber = sanitizeText(payload?.phoneNumber, 30);
  const email = sanitizeText(payload?.email, 160);
  const address = sanitizeText(payload?.address, 300);
  const emergencyContact = sanitizeEmergencyContact(payload?.emergencyContact);

  if (!isUpdate || payload?.fullName !== undefined) {
    if (fullName.length < 2) {
      errors.fullName = 'Patient full name must be at least 2 characters.';
    }
  }

  if (!isUpdate || payload?.dateOfBirth !== undefined) {
    if (!dateOfBirth || !/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) {
      errors.dateOfBirth = 'Valid date of birth (YYYY-MM-DD) is required.';
    } else if (new Date(dateOfBirth) > new Date()) {
      errors.dateOfBirth = 'Date of birth cannot be in the future.';
    }
  }

  if (gender && !PATIENT_GENDERS.includes(gender)) {
    errors.gender = 'Invalid gender option.';
  }

  if (!isUpdate || payload?.phoneNumber !== undefined) {
    if (!isValidPhone(phoneNumber)) {
      errors.phoneNumber = 'Valid phone number (7 to 15 digits) is required.';
    }
  }

  if (email && !isValidEmail(email)) {
    errors.email = 'Please enter a valid email address.';
  }

  if (!isUpdate || payload?.address !== undefined) {
    if (address.length < 5) {
      errors.address = 'Residential address must be at least 5 characters.';
    }
  }

  if (!isUpdate || payload?.emergencyContact !== undefined) {
    if (emergencyContact.name.length < 2) {
      errors.emergencyContactName = 'Emergency contact name is required.';
    }
    if (!isValidPhone(emergencyContact.phoneNumber)) {
      errors.emergencyContactPhone = 'Valid emergency contact phone number is required.';
    }
    if (emergencyContact.relationship.length < 2) {
      errors.emergencyContactRelationship = 'Relationship with patient is required.';
    }
  }

  if (payload?.status !== undefined && !PATIENT_STATUSES.includes(payload.status)) {
    errors.status = 'Patient status must be active or inactive.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    sanitized: {
      fullName,
      dateOfBirth,
      gender,
      phoneNumber,
      normalizedPhone: normalizePhone(phoneNumber),
      email: email.toLowerCase(),
      address,
      profileImage: sanitizeText(payload?.profileImage, 600),
      emergencyContact,
      status: PATIENT_STATUSES.includes(payload?.status) ? payload.status : 'active',
    },
  };
}

/**
 * Field-level allowlist when a patient updates their own permitted personal details.
 * Strictly strips administrative/pharmacist-managed fields (patientId, assignedPharmacistId, status, etc.).
 */
export function pickPatientSelfUpdates(body) {
  const updates = {};

  if (typeof body?.fullName === 'string' && sanitizeText(body.fullName, 120).length >= 2) {
    updates.fullName = sanitizeText(body.fullName, 120);
  }
  if (typeof body?.dateOfBirth === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.dateOfBirth.trim())) {
    updates.dateOfBirth = body.dateOfBirth.trim();
  }
  if (typeof body?.gender === 'string' && PATIENT_GENDERS.includes(body.gender.trim())) {
    updates.gender = body.gender.trim();
  }
  if (typeof body?.phoneNumber === 'string' && isValidPhone(body.phoneNumber)) {
    updates.phoneNumber = sanitizeText(body.phoneNumber, 30);
    updates.normalizedPhone = normalizePhone(updates.phoneNumber);
  }
  if (typeof body?.address === 'string' && sanitizeText(body.address, 300).length >= 5) {
    updates.address = sanitizeText(body.address, 300);
  }
  if (typeof body?.profileImage === 'string') {
    updates.profileImage = sanitizeText(body.profileImage, 600);
  }
  if (body?.emergencyContact && typeof body.emergencyContact === 'object') {
    const ec = sanitizeEmergencyContact(body.emergencyContact);
    if (ec.name.length >= 2 && isValidPhone(ec.phoneNumber) && ec.relationship.length >= 2) {
      updates.emergencyContact = ec;
    }
  }

  return updates;
}

/**
 * Filters a user care profile for a connected user strictly according to
 * patientAccess.permissions (fail-closed: defaults to false when not granted).
 */
export function filterPatientForFamilyAccess(patient, accessRecord) {
  const perms = accessRecord?.permissions || {};
  const canViewBasic = Boolean(perms.viewBasicInfo);
  const canViewEmergency = Boolean(perms.viewEmergencyContact);

  return {
    patientId: patient.patientId || patient.userId || '',
    userId: patient.userId || patient.patientId || '',
    fullName: patient.fullName || accessRecord?.ownerName || '',
    dateOfBirth: canViewBasic ? patient.dateOfBirth || '' : '',
    gender: canViewBasic ? patient.gender || '' : '',
    phoneNumber: canViewBasic ? patient.phoneNumber || '' : '',
    email: canViewBasic ? patient.email || '' : '',
    address: canViewBasic ? patient.address || '' : '',
    profileImage: patient.profileImage || '',
    status: patient.status || 'active',
    emergencyContact: canViewEmergency ? patient.emergencyContact || null : null,
    createdAt: patient.createdAt || null,
    updatedAt: patient.updatedAt || null,
    access: {
      accessId: accessRecord?.accessId || null,
      accessStatus: accessRecord?.accessStatus || 'active',
      relationship: accessRecord?.relationship || '',
      permissions: perms,
      grantedAt: accessRecord?.grantedAt || null,
    },
  };
}

export const filterProfileForConnectedUser = filterPatientForFamilyAccess;
