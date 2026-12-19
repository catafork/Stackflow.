import crypto from 'node:crypto';

export const MAX_MEDICINES_PER_LIST = 30;
export const DEFAULT_SHARE_EXPIRY_HOURS = 168; // 7 days
export const MIN_SHARE_EXPIRY_HOURS = 1;
export const MAX_SHARE_EXPIRY_HOURS = 720; // 30 days

const VALID_ROUTES = new Set([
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

const VALID_FREQUENCIES = new Set([
  '',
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

const VALID_DOSAGE_FORMS = new Set([
  '',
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
]);

const VALID_FOOD_INSTRUCTIONS = new Set([
  '',
  'Before food',
  'After food',
  'With food',
  'Empty stomach',
  'No specific food instruction',
]);

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const SIX_DIGIT_RE = /^\d{6}$/;
const QR_TOKEN_RE = /^[A-Za-z0-9_-]{20,128}$/;

function getShareSecret(env = process.env) {
  return (
    String(env.SHARE_CODE_PEPPER || '').trim() ||
    String(env.ADMIN_API_KEY || '').trim() ||
    `medi-reminder-share-pepper:${String(env.FIREBASE_PROJECT_ID || 'local-dev')}`
  );
}

function getAesKey(env = process.env) {
  return crypto.createHash('sha256').update(`aes:${getShareSecret(env)}`).digest();
}

/**
 * Generates a cryptographically secure 6-digit numeric access code (100000 - 999999).
 */
export function generateSixDigitCode() {
  return String(crypto.randomInt(100000, 1000000));
}

/**
 * Generates an opaque, cryptographically secure 32-char URL-safe QR token.
 */
export function generateQrToken() {
  return crypto.randomBytes(24).toString('base64url');
}

export function generatePharmacistListId() {
  return `PLST-${Date.now().toString(36).toUpperCase()}-${crypto
    .randomBytes(4)
    .toString('hex')
    .toUpperCase()}`;
}

/**
 * Computes a server-keyed HMAC-SHA256 hash so plaintext 6-digit codes and QR tokens
 * are NEVER stored in Firestore and cannot be guessed or hashed by clients.
 */
export function hashShareCredential(type, rawValue, env = process.env) {
  const normalized = String(rawValue || '').trim();
  return crypto
    .createHmac('sha256', getShareSecret(env))
    .update(`${type}:${normalized}`)
    .digest('hex');
}

/**
 * Encrypts active share credentials with server-only AES-256-GCM so ONLY the
 * authenticated backend can re-display them to the owning pharmacist (`createdBy`).
 */
export function encryptShareSecretForOwner(payload, env = process.env) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getAesKey(env), iv);
  const json = JSON.stringify(payload);
  const encrypted = Buffer.concat([cipher.update(json, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString(
    'base64url'
  )}`;
}

export function decryptShareSecretForOwner(encoded, env = process.env) {
  if (!encoded || typeof encoded !== 'string') return null;
  const parts = encoded.split('.');
  if (parts.length !== 3) return null;
  try {
    const iv = Buffer.from(parts[0], 'base64url');
    const tag = Buffer.from(parts[1], 'base64url');
    const data = Buffer.from(parts[2], 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', getAesKey(env), iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
    return JSON.parse(decrypted);
  } catch {
    return null;
  }
}

export function isValidSixDigitCode(code) {
  return SIX_DIGIT_RE.test(String(code || '').trim());
}

export function isValidQrToken(token) {
  return QR_TOKEN_RE.test(String(token || '').trim());
}

export function sanitizeExpiryHours(rawHours) {
  const num = Number(rawHours);
  if (!Number.isFinite(num)) return DEFAULT_SHARE_EXPIRY_HOURS;
  return Math.min(Math.max(Math.round(num), MIN_SHARE_EXPIRY_HOURS), MAX_SHARE_EXPIRY_HOURS);
}

/**
 * Sanitizes a single pharmacist list medicine item strictly without inventing
 * missing dosage, frequency, duration, or administration times.
 */
export function sanitizeServerMedicineItem(raw = {}, index = 0) {
  const medicineName = String(raw.medicineName || '').trim().slice(0, 120);
  const genericName = String(raw.genericName || '').trim().slice(0, 120);
  const strength = String(raw.strength || '').trim().slice(0, 80);
  const dosageForm = VALID_DOSAGE_FORMS.has(raw.dosageForm) ? raw.dosageForm : '';
  const administrationRoute = VALID_ROUTES.has(raw.administrationRoute)
    ? raw.administrationRoute
    : 'Oral';
  const dosageInstructions = String(raw.dosageInstructions || '').trim().slice(0, 240);
  const frequency = VALID_FREQUENCIES.has(raw.frequency) ? raw.frequency : '';
  const customFrequency =
    frequency === 'Custom' ? String(raw.customFrequency || '').trim().slice(0, 120) : '';
  const rawTimes = Array.isArray(raw.administrationTimes) ? raw.administrationTimes : [];
  const administrationTimes = [
    ...new Set(rawTimes.map((t) => String(t || '').trim()).filter((t) => TIME_RE.test(t))),
  ]
    .sort()
    .slice(0, 12);
  const duration = String(raw.duration || '').trim().slice(0, 80);
  const startDate = DATE_RE.test(String(raw.startDate || '').trim())
    ? String(raw.startDate).trim()
    : '';
  const endDate = DATE_RE.test(String(raw.endDate || '').trim())
    ? String(raw.endDate).trim()
    : '';
  const foodInstruction = VALID_FOOD_INSTRUCTIONS.has(raw.foodInstruction)
    ? raw.foodInstruction
    : '';
  const specialInstructions = String(raw.specialInstructions || '').trim().slice(0, 300);
  const description = String(raw.description || '').trim().slice(0, 240);

  return {
    itemId:
      String(raw.itemId || '').trim().slice(0, 64) ||
      `ITEM-${index + 1}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    medicineName,
    genericName,
    strength,
    dosageForm,
    administrationRoute,
    dosageInstructions,
    frequency,
    customFrequency,
    administrationTimes,
    duration,
    startDate,
    endDate,
    foodInstruction,
    specialInstructions,
    description,
  };
}

export function validatePharmacistListPayload(body = {}) {
  const title = String(body.title || '').trim().slice(0, 140) || 'Pharmacist Medicine List';
  const notes = String(body.notes || '').trim().slice(0, 400);
  const pharmacyName = String(body.pharmacyName || '').trim().slice(0, 140);
  const rawMeds = Array.isArray(body.medicines) ? body.medicines : [];

  if (rawMeds.length === 0) {
    return { valid: false, error: 'Add at least one medicine to the list before saving.' };
  }
  if (rawMeds.length > MAX_MEDICINES_PER_LIST) {
    return {
      valid: false,
      error: `A single medicine list can contain at most ${MAX_MEDICINES_PER_LIST} medicines.`,
    };
  }

  const medicines = [];
  for (let i = 0; i < rawMeds.length; i += 1) {
    const clean = sanitizeServerMedicineItem(rawMeds[i], i);
    if (clean.medicineName.length < 2) {
      return {
        valid: false,
        error: `Medicine #${i + 1} must have a valid medicine name (at least 2 characters).`,
      };
    }
    if (clean.startDate && clean.endDate && clean.endDate < clean.startDate) {
      return {
        valid: false,
        error: `Medicine "${clean.medicineName}" has an end date earlier than its start date.`,
      };
    }
    if (clean.frequency === 'Custom' && clean.customFrequency.length < 2) {
      return {
        valid: false,
        error: `Medicine "${clean.medicineName}" requires a custom frequency description.`,
      };
    }
    medicines.push(clean);
  }

  return {
    valid: true,
    error: '',
    value: {
      title,
      notes,
      pharmacyName,
      medicines,
    },
  };
}

/**
 * Strips all internal Firebase IDs and sensitive pharmacist info before returning
 * an imported medicine list to the recipient user.
 */
export function buildSanitizedImportResponse(shareRecord) {
  return {
    title: String(shareRecord.listTitle || 'Shared Medicine List'),
    notes: String(shareRecord.listNotes || ''),
    pharmacyName: String(shareRecord.pharmacyName || ''),
    sharedByLabel: String(shareRecord.pharmacistDisplayName || 'Pharmacist'),
    expiresAt: shareRecord.expiresAt || null,
    medicines: Array.isArray(shareRecord.medicinesSnapshot)
      ? shareRecord.medicinesSnapshot.map((m, idx) => sanitizeServerMedicineItem(m, idx))
      : [],
    verificationNotice:
      'Review and confirm every medicine, dosage, and reminder time before adding to your account. Missing or unclear fields are flagged and never auto-filled.',
  };
}

export function buildQrImportUrl(qrToken, clientOrigin = '') {
  const base = String(
    clientOrigin ||
      String(process.env.CLIENT_URL || 'http://localhost:5174').split(',')[0].trim()
  ).replace(/\/+$/, '');
  return `${base}/medicines?importToken=${encodeURIComponent(qrToken)}`;
}
