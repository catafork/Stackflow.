import crypto from 'node:crypto';

export function generateEmergencyContactId() {
  return `EMG-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

export function validateEmergencyContactPayload(values = {}) {
  const errors = {};
  const fullName = String(values.fullName || '').trim();
  const phoneNumber = String(values.phoneNumber || '').trim();
  const email = String(values.email || '').trim();
  const relationship = String(values.relationship || '').trim().slice(0, 60);
  const notes = String(values.notes || '').trim().slice(0, 240);
  const priority = values.priority === 'primary' ? 'primary' : 'secondary';

  if (fullName.length < 2 || fullName.length > 120) {
    errors.fullName = 'Contact name must be between 2 and 120 characters.';
  }

  const digits = phoneNumber.replace(/[\s\-()+]/g, '');
  if (!digits || !/^\d{7,15}$/.test(digits)) {
    errors.phoneNumber = 'Enter a valid phone number (7 to 15 digits).';
  }

  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.email = 'Enter a valid email address or leave blank.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    sanitized: {
      fullName: fullName.slice(0, 120),
      phoneNumber: phoneNumber.slice(0, 30),
      email: email.slice(0, 160),
      relationship,
      notes,
      priority,
    },
  };
}
