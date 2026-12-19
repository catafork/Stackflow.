export const VALID_NOTIFICATION_CATEGORIES = new Set([
  'medicine',
  'refill',
  'family',
  'medicine_update',
  'connection',
  'message',
]);

export const DEFAULT_NOTIFICATION_PREFERENCES = {
  medicineReminders: true,
  missedMedicineAlerts: true,
  refillAlerts: true,
  familyUpdates: true,
  connectionRequests: true,
  medicineScheduleUpdates: true,
  prescriptionUpdates: true,
  permissionChanges: true,
  messageNotifications: true,
  hideSensitivePushPreviews: true,
};

export function sanitizeNotificationPreferences(raw = {}) {
  const result = {};
  for (const [key, fallback] of Object.entries(DEFAULT_NOTIFICATION_PREFERENCES)) {
    result[key] = raw?.[key] !== undefined ? Boolean(raw[key]) : fallback;
  }
  return result;
}

export function isNotificationEnabledForEvent(eventType = '', category = '', prefs = {}) {
  const clean = sanitizeNotificationPreferences(prefs);

  if (eventType === 'reminder_missed' || eventType === 'missed') {
    return clean.missedMedicineAlerts;
  }
  if (category === 'medicine') {
    return clean.medicineReminders;
  }
  if (category === 'refill') {
    return clean.refillAlerts;
  }
  if (category === 'family') {
    return clean.familyUpdates;
  }
  if (category === 'medicine_update') {
    if (eventType.includes('prescription')) return clean.prescriptionUpdates;
    return clean.medicineScheduleUpdates;
  }
  if (category === 'connection') {
    if (eventType.includes('permission')) return clean.permissionChanges;
    return clean.connectionRequests;
  }
  if (category === 'message') {
    return clean.messageNotifications;
  }
  return true;
}

export function buildPrivacySafePushContent({
  title,
  message,
  category = 'medicine',
  eventType = '',
  hideSensitivePushPreviews = true,
}) {
  if (!hideSensitivePushPreviews) {
    return { title, body: message };
  }

  if (category === 'medicine') {
    if (eventType === 'reminder_missed' || eventType === 'missed') {
      return {
        title: 'Medi Reminder — Missed Reminder',
        body: 'A scheduled medicine reminder passed its confirmation window. Open Medi Reminder to view details.',
      };
    }
    return {
      title: 'Medi Reminder — Medicine Reminder',
      body: 'You have a scheduled medicine reminder due. Open Medi Reminder to view and confirm.',
    };
  }

  if (category === 'family') {
    return {
      title: 'Medi Reminder — Care Circle Update',
      body: 'A connected user recorded a medicine activity update. Open Medi Reminder to view.',
    };
  }

  if (category === 'refill') {
    return {
      title: 'Medi Reminder — Refill Reminder',
      body: 'A tracked medicine may need a refill soon. Open Medi Reminder to review inventory details.',
    };
  }

  if (category === 'medicine_update') {
    return {
      title: 'Medi Reminder — Schedule or Prescription Update',
      body: 'There is a medicine schedule or prescription update. Open Medi Reminder to view details.',
    };
  }

  if (category === 'message') {
    return {
      title: 'Medi Reminder — New Message',
      body: 'You received a new message from a connected user. Open Medi Reminder to read.',
    };
  }

  return { title, body: message };
}

export function buildNotificationId(recipientId, dedupeKey) {
  const safeKey = String(dedupeKey || `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`)
    .replace(/[^A-Za-z0-9_-]/g, '_')
    .slice(0, 90);
  return `${recipientId}_${safeKey}`;
}
