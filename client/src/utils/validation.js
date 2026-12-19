export const PROFILE_TAGS = [
  {
    value: 'patient',
    label: 'Patient',
    description: 'Editable label — manage your medicines, schedules, and who can access your care data',
  },
  {
    value: 'family_member',
    label: 'Family Member',
    description: 'Editable label — connect with loved ones using invite codes and support their care',
  },
  {
    value: 'pharmacist',
    label: 'Pharmacist',
    description: 'Editable label — collaborate with connected users according to permissions they grant you',
  },
];

// Kept as alias for backward compatibility across existing imports.
export const ACCOUNT_ROLES = PROFILE_TAGS;

export function getProfileTagLabel(tag) {
  const found = PROFILE_TAGS.find((t) => t.value === tag);
  if (found) return found.label;
  if (tag === 'admin') return 'Administrator';
  return 'Patient';
}

export const PERMISSION_DEFINITIONS = [
  {
    key: 'viewBasicInfo',
    label: 'View basic profile details',
    description: 'See full name, phone number, email, date of birth, and home address.',
    category: 'Profile',
  },
  {
    key: 'viewEmergencyContact',
    label: 'View emergency contact',
    description: 'See emergency contact name, phone number, and relationship.',
    category: 'Profile',
  },
  {
    key: 'viewMedicines',
    label: 'View medicine information',
    description: 'See active and past medicines, strengths, and dosage instructions.',
    category: 'Medicines',
  },
  {
    key: 'viewMedicineSchedules',
    label: 'View medicine schedules',
    description: 'See scheduled daily times, frequencies, and treatment date ranges.',
    category: 'Medicines',
  },
  {
    key: 'viewReminderStatuses',
    label: 'View reminder statuses',
    description: 'See live Due, Upcoming, Snoozed, Taken, Skipped, and Missed statuses.',
    category: 'Medicines',
  },
  {
    key: 'viewReminderHistory',
    label: 'View medicine & reminder history',
    description: 'See daily, weekly, and monthly medicine history and event timelines.',
    category: 'History & Reports',
  },
  {
    key: 'viewAdherenceStats',
    label: 'View adherence statistics',
    description: 'See completion percentages and adherence trend reports.',
    category: 'History & Reports',
  },
  {
    key: 'viewPrescriptions',
    label: 'View prescriptions',
    description: 'See linked prescription references and prescriber details.',
    category: 'Prescriptions',
  },
  {
    key: 'viewRefillInfo',
    label: 'View refill information',
    description: 'See medicine end dates and refill reminder information.',
    category: 'Prescriptions',
  },
  {
    key: 'receiveCareUpdates',
    label: 'Receive activity notifications',
    description: 'Receive real-time alerts when medicines are taken, skipped, missed, or updated.',
    category: 'Communication',
  },
  {
    key: 'sendMessages',
    label: 'Send messages',
    description: 'Send and receive private real-time care messages with this user.',
    category: 'Communication',
  },
  {
    key: 'editMedicines',
    label: 'Edit medicine records',
    description: 'Add, edit, complete, or discontinue medicines and modify schedules.',
    category: 'Manage (Write)',
  },
  {
    key: 'managePrescriptions',
    label: 'Manage prescriptions',
    description: 'Attach or update prescription references and prescriber details.',
    category: 'Manage (Write)',
  },
  {
    key: 'editProfile',
    label: 'Edit care profile details',
    description: 'Update personal care contact details, address, and emergency contact.',
    category: 'Manage (Write)',
  },
  {
    key: 'recordReminders',
    label: 'Record Taken / Skipped / Snooze',
    description: 'Confirm Taken, Skipped, or Snooze for due medicine reminders on your behalf.',
    category: 'Manage (Write)',
  },
  {
    key: 'manageRefills',
    label: 'Manage medicine inventory & refills',
    description: 'Update available quantities, refill thresholds, and record medicine refills.',
    category: 'Manage (Write)',
  },
  {
    key: 'exportReports',
    label: 'Export adherence & analytics reports',
    description: 'Download authorized adherence and refill reports as CSV or printable PDF.',
    category: 'History & Reports',
  },
  {
    key: 'viewMedicalReports',
    label: 'View medical reports & AI summaries',
    description: 'View uploaded lab reports, scans, extracted OCR text, and AI summaries.',
    category: 'Medical Documents',
  },
  {
    key: 'uploadMedicalReports',
    label: 'Upload medical reports',
    description: 'Upload new medical reports and trigger AI OCR processing for this profile.',
    category: 'Medical Documents',
  },
];

export const PERMISSION_KEYS = PERMISSION_DEFINITIONS.map((p) => p.key);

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

// Least-privilege approval defaults: only basic profile visibility starts enabled;
// all sensitive medical, history, notification, and write scopes require explicit opt-in.
export const DEFAULT_APPROVAL_PERMISSIONS = {
  ...EMPTY_PERMISSIONS,
  viewBasicInfo: true,
};

export function sanitizePermissions(raw) {
  const clean = { ...EMPTY_PERMISSIONS };
  if (!raw || typeof raw !== 'object') return clean;
  for (const key of PERMISSION_KEYS) {
    clean[key] = Boolean(raw[key]);
  }
  return clean;
}

export function validateEmail(email) {
  if (!email || !email.trim()) return 'Email address is required.';
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  return valid ? '' : 'Please enter a valid email address.';
}

export function validatePhoneNumber(phone) {
  if (!phone || !phone.trim()) return 'Phone number is required.';
  const digits = phone.replace(/[\s\-()+]/g, '');
  if (!/^\d{7,15}$/.test(digits)) {
    return 'Enter a valid phone number (7 to 15 digits).';
  }
  return '';
}

export function evaluatePasswordStrength(password = '') {
  const checks = {
    minLength: password.length >= 8,
    uppercase: /[A-Z]/.test(password),
    lowercase: /[a-z]/.test(password),
    number: /\d/.test(password),
    special: /[^A-Za-z0-9]/.test(password),
  };

  const score = Object.values(checks).filter(Boolean).length;
  let label = 'Weak';
  let color = '#b91c1c';

  if (score === 5) {
    label = 'Strong';
    color = '#15803d';
  } else if (score >= 3) {
    label = 'Fair';
    color = '#b45309';
  }

  return { checks, score, label, color, isStrongEnough: score >= 4 && checks.minLength };
}

export function validatePassword(password) {
  if (!password) return 'Password is required.';
  const { checks, isStrongEnough } = evaluatePasswordStrength(password);
  if (!checks.minLength) return 'Password must be at least 8 characters long.';
  if (!isStrongEnough) {
    return 'Use uppercase, lowercase, a number, and/or a special character for a stronger password.';
  }
  return '';
}

export function validateRegistrationForm(values, options = { requirePassword: true }) {
  const errors = {};

  if (!values.fullName || values.fullName.trim().length < 2) {
    errors.fullName = 'Full name must be at least 2 characters.';
  }

  if (options.requirePassword) {
    const emailErr = validateEmail(values.email);
    if (emailErr) errors.email = emailErr;

    const passErr = validatePassword(values.password);
    if (passErr) errors.password = passErr;

    if (values.confirmPassword !== values.password) {
      errors.confirmPassword = 'Passwords do not match.';
    }
  }

  const phoneErr = validatePhoneNumber(values.phoneNumber);
  if (phoneErr) errors.phoneNumber = phoneErr;

  const selectedTag = values.profileTag || values.role;
  if (!['patient', 'family_member', 'pharmacist'].includes(selectedTag)) {
    errors.role = 'Please select a profile tag.';
  }

  return errors;
}

/**
 * Equal routing for all verified active users regardless of editable profile tag.
 */
export function getDashboardPathForUser(firebaseUser, userProfile) {
  if (!firebaseUser) return '/login';
  if (!userProfile) return '/complete-profile';

  if (userProfile.accountStatus === 'suspended') {
    return '/account-restricted';
  }

  if (!firebaseUser.emailVerified) {
    return '/verify-email';
  }

  if (userProfile.role === 'admin') {
    return '/dashboard/admin';
  }

  return '/dashboard';
}

export function calculateProfileCompleteness(userProfile) {
  if (!userProfile) return { percent: 0, missing: [] };

  const checks = [
    ['Full Name', Boolean(userProfile.fullName)],
    ['Phone Number', Boolean(userProfile.phoneNumber)],
    ['Profile Picture', Boolean(userProfile.profileImage)],
    ['Verified Email', Boolean(userProfile.emailVerified)],
    ['Date of Birth', Boolean(userProfile.dateOfBirth)],
    ['Emergency Contact', Boolean(userProfile.emergencyContact)],
    ['Home Address', Boolean(userProfile.address)],
  ];

  const completed = checks.filter(([, ok]) => ok).length;
  const missing = checks.filter(([, ok]) => !ok).map(([label]) => label);
  return {
    percent: Math.round((completed / checks.length) * 100),
    missing,
  };
}
