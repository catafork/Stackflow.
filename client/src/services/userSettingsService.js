import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../firebase/firebaseConfig';
import { withTimeout } from '../utils/firestoreHelpers';
import { DEFAULT_ALARM_VOICE_ID, VALID_ALARM_VOICE_IDS } from '../utils/alarmAudio';
import { DEFAULT_ROUTINE_TIMES, sanitizeRoutineTimes } from '../utils/routineTimes';

export const VALID_THEMES = ['light', 'dark', 'system'];
export const VALID_FONT_SIZES = ['small', 'default', 'large', 'xlarge'];
export const VALID_LANGUAGES = ['en', 'ne'];

export const DEFAULT_USER_SETTINGS = {
  theme: 'light',
  fontSize: 'default',
  highContrast: false,
  reducedMotion: false,
  language: 'en',
  routineTimes: { ...DEFAULT_ROUTINE_TIMES },
  voiceAlarmEnabled: true,
  alarmVoice: DEFAULT_ALARM_VOICE_ID,
};

export const DEFAULT_PRIVACY_SETTINGS = {
  defaultShareBasicInfo: true,
  defaultShareEmergencyContact: false,
  defaultShareMedicines: false,
  defaultShareHistory: false,
  defaultShareNotifications: false,
};

export function sanitizeUserSettings(raw = {}) {
  return {
    theme: VALID_THEMES.includes(raw?.theme) ? raw.theme : DEFAULT_USER_SETTINGS.theme,
    fontSize: VALID_FONT_SIZES.includes(raw?.fontSize)
      ? raw.fontSize
      : DEFAULT_USER_SETTINGS.fontSize,
    highContrast: Boolean(raw?.highContrast),
    reducedMotion: Boolean(raw?.reducedMotion),
    language: VALID_LANGUAGES.includes(raw?.language)
      ? raw.language
      : DEFAULT_USER_SETTINGS.language,
    routineTimes: sanitizeRoutineTimes(raw?.routineTimes),
    voiceAlarmEnabled:
      raw?.voiceAlarmEnabled !== undefined
        ? Boolean(raw.voiceAlarmEnabled)
        : DEFAULT_USER_SETTINGS.voiceAlarmEnabled,
    alarmVoice: VALID_ALARM_VOICE_IDS.includes(raw?.alarmVoice)
      ? raw.alarmVoice
      : DEFAULT_USER_SETTINGS.alarmVoice,
  };
}

export function sanitizePrivacySettings(raw = {}) {
  return {
    defaultShareBasicInfo:
      raw?.defaultShareBasicInfo !== undefined ? Boolean(raw.defaultShareBasicInfo) : true,
    defaultShareEmergencyContact: Boolean(raw?.defaultShareEmergencyContact),
    defaultShareMedicines: Boolean(raw?.defaultShareMedicines),
    defaultShareHistory: Boolean(raw?.defaultShareHistory),
    defaultShareNotifications: Boolean(raw?.defaultShareNotifications),
  };
}

export function subscribeToUserSettings(userId, onData, onError) {
  if (!userId) return () => {};
  return onSnapshot(
    doc(db, 'userSettings', userId),
    (snap) => {
      if (snap.exists()) {
        onData(sanitizeUserSettings(snap.data()));
      }
    },
    (err) => onError?.(err)
  );
}

export async function saveUserSettings(userId, rawSettings) {
  const clean = sanitizeUserSettings(rawSettings);
  if (!userId) return clean;
  await withTimeout(
    setDoc(
      doc(db, 'userSettings', userId),
      {
        userId,
        ...clean,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    ),
    10000
  );
  return clean;
}

export function subscribeToPrivacySettings(userId, onData, onError) {
  if (!userId) return () => {};
  return onSnapshot(
    doc(db, 'privacySettings', userId),
    (snap) => {
      onData(sanitizePrivacySettings(snap.exists() ? snap.data() : {}));
    },
    (err) => onError?.(err)
  );
}

export async function savePrivacySettings(userId, rawPrivacy) {
  const clean = sanitizePrivacySettings(rawPrivacy);
  if (!userId) return clean;
  await withTimeout(
    setDoc(
      doc(db, 'privacySettings', userId),
      {
        userId,
        ...clean,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    ),
    10000
  );
  return clean;
}
