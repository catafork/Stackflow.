import { validateEmail, validatePhoneNumber } from './validation';

export const GENDER_OPTIONS = [
  { value: '', label: 'Prefer not to specify' },
  { value: 'female', label: 'Female' },
  { value: 'male', label: 'Male' },
  { value: 'non_binary', label: 'Non-binary' },
  { value: 'prefer_not_to_say', label: 'Prefer not to say' },
  { value: 'other', label: 'Other' },
];

export const PATIENT_SORT_OPTIONS = [
  { value: 'newest', label: 'Newest First' },
  { value: 'oldest', label: 'Oldest First' },
  { value: 'name_asc', label: 'Name A–Z' },
  { value: 'name_desc', label: 'Name Z–A' },
];

export const PATIENT_STATUS_FILTERS = [
  { value: 'all', label: 'All Patients' },
  { value: 'active', label: 'Active Patients' },
  { value: 'inactive', label: 'Inactive Patients' },
  { value: 'recent', label: 'Recently Added (30 days)' },
];

export function normalizePhone(phone = '') {
  return String(phone).replace(/[\s\-()+]/g, '');
}

export function generatePatientId() {
  const year = new Date().getFullYear();
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 6; i += 1) {
    suffix += chars[Math.floor(Math.random() * chars.length)];
  }
  return `PAT-${year}-${suffix}`;
}

export function toMillis(timestamp) {
  if (!timestamp) return 0;
  if (typeof timestamp.toMillis === 'function') return timestamp.toMillis();
  if (typeof timestamp.toDate === 'function') return timestamp.toDate().getTime();
  if (timestamp instanceof Date) return timestamp.getTime();
  if (typeof timestamp === 'object' && typeof timestamp._seconds === 'number') {
    return timestamp._seconds * 1000;
  }
  const parsed = Date.parse(timestamp);
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function formatDateValue(timestamp, includeTime = false) {
  const ms = toMillis(timestamp);
  if (!ms) return '—';
  const date = new Date(ms);
  return includeTime ? date.toLocaleString() : date.toLocaleDateString();
}

export function parseLegacyEmergencyContact(raw) {
  if (!raw) {
    return { name: '', phoneNumber: '', relationship: '' };
  }
  if (typeof raw === 'object') {
    return {
      name: raw.name || '',
      phoneNumber: raw.phoneNumber || '',
      relationship: raw.relationship || '',
    };
  }
  // Category 1 stored emergencyContact as a single freeform string
  return {
    name: String(raw),
    phoneNumber: '',
    relationship: '',
  };
}

export function formatEmergencyContactText(emergencyContact) {
  const ec = parseLegacyEmergencyContact(emergencyContact);
  const parts = [ec.name, ec.relationship ? `(${ec.relationship})` : '', ec.phoneNumber].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : 'Not set';
}

export function validatePatientForm(values, { requireEmergencyContact = true } = {}) {
  const errors = {};

  if (!values.fullName || values.fullName.trim().length < 2) {
    errors.fullName = 'Full name must be at least 2 characters.';
  }

  if (!values.dateOfBirth) {
    errors.dateOfBirth = 'Date of birth is required.';
  } else if (new Date(values.dateOfBirth) > new Date()) {
    errors.dateOfBirth = 'Date of birth cannot be in the future.';
  }

  const phoneErr = validatePhoneNumber(values.phoneNumber);
  if (phoneErr) {
    errors.phoneNumber = phoneErr;
  }

  if (values.email && values.email.trim()) {
    const emailErr = validateEmail(values.email);
    if (emailErr) errors.email = emailErr;
  }

  if (!values.address || values.address.trim().length < 5) {
    errors.address = 'Residential address must be at least 5 characters.';
  }

  const ecName = values.emergencyContactName?.trim() || '';
  const ecPhone = values.emergencyContactPhone?.trim() || '';
  const ecRel = values.emergencyContactRelationship?.trim() || '';

  if (requireEmergencyContact || ecName || ecPhone || ecRel) {
    if (ecName.length < 2) {
      errors.emergencyContactName = 'Emergency contact name is required.';
    }
    const ecPhoneErr = validatePhoneNumber(ecPhone);
    if (ecPhoneErr) {
      errors.emergencyContactPhone = 'Enter a valid emergency contact phone number (7 to 15 digits).';
    }
    if (ecRel.length < 2) {
      errors.emergencyContactRelationship = 'Relationship with patient is required.';
    }
  }

  return errors;
}

export function computePatientStats(patients = [], recentDays = 30) {
  const cutoffMs = Date.now() - recentDays * 24 * 60 * 60 * 1000;
  let active = 0;
  let inactive = 0;
  let recent = 0;

  for (const patient of patients) {
    if (patient.status === 'inactive') {
      inactive += 1;
    } else {
      active += 1;
    }
    if (toMillis(patient.createdAt) >= cutoffMs) {
      recent += 1;
    }
  }

  return {
    total: patients.length,
    active,
    inactive,
    recent,
  };
}

export function filterAndSortPatients(
  patients = [],
  { search = '', statusFilter = 'all', pharmacistFilter = 'all', sortBy = 'newest', recentDays = 30 } = {}
) {
  const query = search.trim().toLowerCase();
  const normalizedQueryPhone = normalizePhone(query);
  const cutoffMs = Date.now() - recentDays * 24 * 60 * 60 * 1000;

  const filtered = patients.filter((patient) => {
    if (statusFilter === 'active' && patient.status !== 'active') return false;
    if (statusFilter === 'inactive' && patient.status !== 'inactive') return false;
    if (statusFilter === 'recent' && toMillis(patient.createdAt) < cutoffMs) return false;
    if (
      pharmacistFilter &&
      pharmacistFilter !== 'all' &&
      patient.assignedPharmacistId !== pharmacistFilter
    ) {
      return false;
    }

    if (!query) return true;

    const fullName = (patient.fullName || '').toLowerCase();
    const patientId = (patient.patientId || '').toLowerCase();
    const email = (patient.email || '').toLowerCase();
    const phone = (patient.phoneNumber || '').toLowerCase();
    const normalizedPhone = normalizePhone(patient.phoneNumber || '');

    return (
      fullName.includes(query) ||
      patientId.includes(query) ||
      email.includes(query) ||
      phone.includes(query) ||
      (normalizedQueryPhone.length >= 3 && normalizedPhone.includes(normalizedQueryPhone))
    );
  });

  const sorted = [...filtered].sort((a, b) => {
    switch (sortBy) {
      case 'oldest':
        return toMillis(a.createdAt) - toMillis(b.createdAt);
      case 'name_asc':
        return (a.fullName || '').localeCompare(b.fullName || '', undefined, { sensitivity: 'base' });
      case 'name_desc':
        return (b.fullName || '').localeCompare(a.fullName || '', undefined, { sensitivity: 'base' });
      case 'newest':
      default:
        return toMillis(b.createdAt) - toMillis(a.createdAt);
    }
  });

  return sorted;
}

export function formatGenderLabel(gender) {
  const match = GENDER_OPTIONS.find((opt) => opt.value === gender);
  if (match && gender) return match.label;
  return gender ? gender.replace(/_/g, ' ') : 'Not specified';
}
