import crypto from 'node:crypto';

export const MAX_MESSAGE_LENGTH = 2000;
export const VALID_MESSAGE_TYPES = new Set([
  'text',
  'medicine_reminder',
  'schedule_update',
  'missed_reminder',
  'care_update',
]);

export function buildConversationId(uidA, uidB) {
  const a = String(uidA || '').trim();
  const b = String(uidB || '').trim();
  if (!a || !b || a === b) {
    throw new Error('Two distinct user IDs are required for a conversation.');
  }
  return a < b ? `${a}__${b}` : `${b}__${a}`;
}

export function getSortedParticipantIds(uidA, uidB) {
  const a = String(uidA || '').trim();
  const b = String(uidB || '').trim();
  if (!a || !b || a === b) {
    throw new Error('Two distinct user IDs are required.');
  }
  return a < b ? [a, b] : [b, a];
}

export function generateServerMessageId() {
  return `MSG-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
}

export function validateMessagePayload({ text, messageType = 'text', medicineContext = null }) {
  const cleanText = String(text || '').trim();
  if (!cleanText) {
    return { valid: false, error: 'Message cannot be empty.' };
  }
  if (cleanText.length > MAX_MESSAGE_LENGTH) {
    return {
      valid: false,
      error: `Message must be ${MAX_MESSAGE_LENGTH} characters or fewer.`,
    };
  }
  const cleanType = VALID_MESSAGE_TYPES.has(messageType) ? messageType : 'text';

  let cleanContext = null;
  if (medicineContext && typeof medicineContext === 'object') {
    const medicineName = String(medicineContext.medicineName || '').trim().slice(0, 120);
    const scheduledTime = String(medicineContext.scheduledTime || '').trim().slice(0, 40);
    const dosageNote = String(medicineContext.dosageNote || '').trim().slice(0, 140);
    if (medicineName) {
      cleanContext = {
        medicineName,
        scheduledTime,
        dosageNote,
      };
    }
  }

  return {
    valid: true,
    error: '',
    value: {
      text: cleanText,
      messageType: cleanType,
      medicineContext: cleanContext,
    },
  };
}
