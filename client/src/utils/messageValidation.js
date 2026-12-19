import { validateLocationPayload } from './callValidation';

export const MAX_MESSAGE_LENGTH = 2000;
export const MESSAGE_PAGE_SIZE = 30;

export const MESSAGE_TYPES = [
  { value: 'text', label: 'Message', badge: null },
  { value: 'location', label: 'Shared Location', badge: 'Shared Location' },
  { value: 'medicine_reminder', label: 'Medicine Reminder', badge: 'Medicine Reminder' },
  { value: 'schedule_update', label: 'Schedule Update', badge: 'Schedule Update' },
  { value: 'missed_reminder', label: 'Missed Reminder', badge: 'Missed Dose Follow-up' },
  { value: 'care_update', label: 'Care Update', badge: 'Care Update' },
];

export const VALID_MESSAGE_TYPES = new Set(MESSAGE_TYPES.map((t) => t.value));

export function getMessageTypeLabel(type) {
  const found = MESSAGE_TYPES.find((t) => t.value === type);
  return found?.badge || null;
}

/**
 * Canonical deterministic conversation ID for a 1-to-1 pair of users.
 * Always sorted lexicographically so A↔B maps to a single unique document ID.
 */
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

export function parseConversationParticipants(conversationId) {
  const parts = String(conversationId || '').split('__');
  if (parts.length !== 2 || !parts[0] || !parts[1] || parts[0] === parts[1]) {
    return null;
  }
  return parts;
}

export function generateMessageId() {
  let randomHex = '';
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const bytes = new Uint8Array(6);
    crypto.getRandomValues(bytes);
    randomHex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();
  } else {
    randomHex = Math.random().toString(36).slice(2, 10).toUpperCase();
  }
  return `MSG-${Date.now().toString(36).toUpperCase()}-${randomHex}`;
}

export function validateMessagePayload({
  text,
  messageType = 'text',
  medicineContext = null,
  location = null,
}) {
  const cleanType = VALID_MESSAGE_TYPES.has(messageType) ? messageType : 'text';
  let cleanLocation = null;

  if (cleanType === 'location') {
    const locCheck = validateLocationPayload(location);
    if (!locCheck.valid) {
      return { valid: false, error: locCheck.error };
    }
    cleanLocation = locCheck.value;
  }

  const rawText = String(text || '').trim();
  const cleanText =
    cleanType === 'location' && !rawText ? 'Shared current location' : rawText;

  if (!cleanText) {
    return { valid: false, error: 'Message cannot be empty.' };
  }
  if (cleanText.length > MAX_MESSAGE_LENGTH) {
    return {
      valid: false,
      error: `Message must be ${MAX_MESSAGE_LENGTH} characters or fewer.`,
    };
  }

  let cleanContext = null;
  if (medicineContext && typeof medicineContext === 'object') {
    const medicineName = String(medicineContext.medicineName || '').trim().slice(0, 120);
    const scheduledTime = String(medicineContext.scheduledTime || '').trim().slice(0, 40);
    const dosageNote = String(medicineContext.dosageNote || '').trim().slice(0, 140);
    // Explicitly strip prescription IDs / sensitive clinical records from chat metadata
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
      location: cleanLocation,
    },
  };
}

/**
 * Determines whether two users currently have an accepted connection with
 * explicit `sendMessages` permission granted on at least one direction.
 * Never checks Patient / Family Member / Pharmacist profile tags.
 */
export function evaluateMessagingPermission(connectionRecords = [], uidA, uidB) {
  if (!uidA || !uidB || uidA === uidB) {
    return { allowed: false, reason: 'invalid_participants', activeConnection: null };
  }

  const relevant = connectionRecords.filter((c) => {
    const owner = c.ownerId || c.patientId;
    const grantee = c.granteeId || c.familyMemberId;
    return (owner === uidA && grantee === uidB) || (owner === uidB && grantee === uidA);
  });

  const activeWithMessaging = relevant.find(
    (c) => c.accessStatus === 'active' && Boolean(c.permissions?.sendMessages)
  );
  if (activeWithMessaging) {
    return { allowed: true, reason: 'authorized', activeConnection: activeWithMessaging };
  }

  const activeWithoutMessaging = relevant.find((c) => c.accessStatus === 'active');
  if (activeWithoutMessaging) {
    return {
      allowed: false,
      reason: 'messaging_permission_disabled',
      activeConnection: activeWithoutMessaging,
    };
  }

  const pending = relevant.find((c) => c.accessStatus === 'pending');
  if (pending) {
    return { allowed: false, reason: 'connection_pending', activeConnection: null };
  }

  const revoked = relevant.find((c) =>
    ['revoked', 'declined', 'cancelled', 'expired'].includes(c.accessStatus)
  );
  if (revoked) {
    return { allowed: false, reason: 'connection_revoked', activeConnection: null };
  }

  return { allowed: false, reason: 'not_connected', activeConnection: null };
}

export function formatMessageTimestamp(value) {
  if (!value) return '';
  const date =
    typeof value?.toDate === 'function'
      ? value.toDate()
      : value instanceof Date
        ? value
        : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export function formatConversationPreviewTime(value, nowMs = Date.now()) {
  if (!value) return '';
  const date =
    typeof value?.toDate === 'function'
      ? value.toDate()
      : value instanceof Date
        ? value
        : new Date(value);
  if (Number.isNaN(date.getTime())) return '';

  const diffMs = nowMs - date.getTime();
  if (diffMs < 60000) return 'Just now';
  const todayStr = new Date(nowMs).toDateString();
  const yesterdayStr = new Date(nowMs - 86400000).toDateString();
  if (date.toDateString() === todayStr) {
    return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
  if (date.toDateString() === yesterdayStr) {
    return 'Yesterday';
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export function formatPresenceStatus(presence, nowMs = Date.now()) {
  if (!presence) return { isOnline: false, label: 'Offline' };
  const lastSeenMs =
    typeof presence.lastSeenAt?.toMillis === 'function'
      ? presence.lastSeenAt.toMillis()
      : presence.lastSeenAt instanceof Date
        ? presence.lastSeenAt.getTime()
        : typeof presence.lastSeenAt === 'number'
          ? presence.lastSeenAt
          : 0;

  // Consider reliably online only if heartbeat was within the last 4 minutes
  if (presence.online && lastSeenMs && nowMs - lastSeenMs <= 4 * 60 * 1000) {
    return { isOnline: true, label: 'Online' };
  }
  if (!lastSeenMs) {
    return { isOnline: false, label: 'Offline' };
  }
  const diffMin = Math.max(1, Math.floor((nowMs - lastSeenMs) / 60000));
  if (diffMin < 60) {
    return { isOnline: false, label: `Active ${diffMin}m ago` };
  }
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) {
    return { isOnline: false, label: `Active ${diffHours}h ago` };
  }
  return { isOnline: false, label: 'Offline' };
}

export function groupMessagesByDay(messages = [], nowMs = Date.now()) {
  const todayStr = new Date(nowMs).toDateString();
  const yesterdayStr = new Date(nowMs - 86400000).toDateString();
  const groups = [];
  const byKey = {};

  for (const msg of messages) {
    const ms =
      typeof msg.createdAt?.toMillis === 'function'
        ? msg.createdAt.toMillis()
        : msg.createdAt instanceof Date
          ? msg.createdAt.getTime()
          : typeof msg.clientCreatedAtMs === 'number'
            ? msg.clientCreatedAtMs
            : nowMs;
    const d = new Date(ms);
    const key = d.toDateString();
    const label =
      key === todayStr
        ? 'Today'
        : key === yesterdayStr
          ? 'Yesterday'
          : d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });

    if (!byKey[key]) {
      byKey[key] = { key, label, items: [] };
      groups.push(byKey[key]);
    }
    byKey[key].items.push(msg);
  }
  return groups;
}

export function buildMedicineUpdateTemplate({ messageType, medicineName, scheduledTime = '' }) {
  const med = medicineName || 'your scheduled medicine';
  const timePart = scheduledTime ? ` (${scheduledTime})` : '';

  switch (messageType) {
    case 'medicine_reminder':
      return `Friendly reminder: it's almost time for ${med}${timePart}. Please confirm once taken.`;
    case 'schedule_update':
      return `Schedule update for ${med}${timePart}: please check the latest Medi Reminder schedule.`;
    case 'missed_reminder':
      return `Checking in about the missed ${med}${timePart} reminder — is everything okay?`;
    case 'care_update':
      return `Care update regarding ${med}: `;
    default:
      return '';
  }
}
