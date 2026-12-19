export const EMERGENCY_PRIORITIES = [
  { value: 'primary', label: 'Primary Contact' },
  { value: 'secondary', label: 'Secondary Contact' },
];

/**
 * Strips formatting to build a safe tel: / sms: phone URI (digits + optional leading +).
 */
export function sanitizeDialPhone(phone = '') {
  const trimmed = String(phone || '').trim();
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return '';
  return hasPlus ? `+${digits}` : digits;
}

export function formatPhoneDisplay(phone = '') {
  const clean = String(phone || '').trim();
  if (!clean) return '';
  const digits = clean.replace(/\D/g, '');
  if (digits.length === 10 && !clean.startsWith('+')) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  return clean;
}

export function buildTelHref(phone = '') {
  const dial = sanitizeDialPhone(phone);
  return dial ? `tel:${dial}` : '';
}

export function buildSmsHref(phone = '', body = '') {
  const dial = sanitizeDialPhone(phone);
  if (!dial) return '';
  const cleanBody = String(body || '').trim();
  return cleanBody ? `sms:${dial}?body=${encodeURIComponent(cleanBody)}` : `sms:${dial}`;
}

export function validateEmergencyContact(values = {}) {
  const errors = {};
  const name = String(values.fullName || '').trim();
  const phone = String(values.phoneNumber || '').trim();
  const email = String(values.email || '').trim();
  const priority = values.priority || 'secondary';

  if (name.length < 2 || name.length > 120) {
    errors.fullName = 'Contact name must be between 2 and 120 characters.';
  }

  const digits = phone.replace(/[\s\-()+]/g, '');
  if (!digits || !/^\d{7,15}$/.test(digits)) {
    errors.phoneNumber = 'Enter a valid phone number (7 to 15 digits).';
  }

  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.email = 'Enter a valid email address or leave blank.';
  }

  if (!['primary', 'secondary'].includes(priority)) {
    errors.priority = 'Priority must be Primary or Secondary.';
  }

  return errors;
}

export function sortEmergencyContacts(contacts = []) {
  return [...contacts].sort((a, b) => {
    const pa = a.priority === 'primary' ? 0 : 1;
    const pb = b.priority === 'primary' ? 0 : 1;
    if (pa !== pb) return pa - pb;
    const oa = Number.isFinite(Number(a.priorityOrder)) ? Number(a.priorityOrder) : 999;
    const ob = Number.isFinite(Number(b.priorityOrder)) ? Number(b.priorityOrder) : 999;
    if (oa !== ob) return oa - ob;
    return String(a.fullName || '').localeCompare(String(b.fullName || ''));
  });
}

export function generateEmergencyContactId() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 6; i += 1) {
    suffix += chars[Math.floor(Math.random() * chars.length)];
  }
  return `EMG-${Date.now().toString(36).toUpperCase()}-${suffix}`;
}
