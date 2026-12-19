import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { translate } from '../i18n/translations';
import {
  DEFAULT_PRIVACY_SETTINGS,
  DEFAULT_USER_SETTINGS,
  sanitizePrivacySettings,
  sanitizeUserSettings,
  savePrivacySettings,
  saveUserSettings,
  subscribeToPrivacySettings,
  subscribeToUserSettings,
} from '../services/userSettingsService';
import { DEFAULT_ROUTINE_TIMES, sanitizeRoutineTimes } from '../utils/routineTimes';
import { useAuth } from '../hooks/useAuth';

const STORAGE_KEY = 'medi_alarm_user_settings';

function readLocalSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return sanitizeUserSettings(JSON.parse(raw));
  } catch {
    // Ignore storage issues
  }
  return { ...DEFAULT_USER_SETTINGS, routineTimes: { ...DEFAULT_ROUTINE_TIMES } };
}

function getSystemTheme() {
  if (typeof window === 'undefined' || !window.matchMedia) return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export const PreferencesContext = createContext(null);

export function PreferencesProvider({ children }) {
  const { firebaseUser } = useAuth();
  const uid = firebaseUser?.uid || null;

  const [settings, setSettings] = useState(readLocalSettings);
  const [privacy, setPrivacy] = useState(DEFAULT_PRIVACY_SETTINGS);
  const [systemTheme, setSystemTheme] = useState(getSystemTheme);

  // Listen to OS dark/light preference changes for 'system' mode
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = (e) => setSystemTheme(e.matches ? 'dark' : 'light');
    if (mq.addEventListener) mq.addEventListener('change', handler);
    else mq.addListener?.(handler);
    return () => {
      if (mq.removeEventListener) mq.removeEventListener('change', handler);
      else mq.removeListener?.(handler);
    };
  }, []);

  // Synchronize settings & privacy defaults live from Firestore across devices
  useEffect(() => {
    if (!uid) {
      setPrivacy(DEFAULT_PRIVACY_SETTINGS);
      return undefined;
    }
    const unsubSettings = subscribeToUserSettings(
      uid,
      (remoteSettings) => {
        setSettings(remoteSettings);
      },
      () => {}
    );
    const unsubPrivacy = subscribeToPrivacySettings(
      uid,
      (remotePrivacy) => {
        setPrivacy(remotePrivacy);
      },
      () => {}
    );
    return () => {
      unsubSettings();
      unsubPrivacy();
    };
  }, [uid]);

  const resolvedTheme = settings.theme === 'system' ? systemTheme : settings.theme;

  // Apply theme, font scale, high contrast, reduced motion, and language to <html>
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', resolvedTheme);
    root.setAttribute('data-font-size', settings.fontSize);
    root.setAttribute(
      'data-large-text',
      String(settings.fontSize === 'large' || settings.fontSize === 'xlarge')
    );
    root.setAttribute('data-high-contrast', String(settings.highContrast));
    root.setAttribute('data-reduced-motion', String(settings.reducedMotion));
    root.setAttribute('lang', settings.language);
    document.title = translate(
      settings.language,
      'app.pageTitle',
      'Medi Reminder — Smart Medicine Reminder & Family Care'
    );

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage write errors
    }
  }, [settings, resolvedTheme]);

  const updateSettings = useCallback(
    async (patch) => {
      const merged = {
        ...settings,
        ...patch,
        routineTimes: patch?.routineTimes
          ? sanitizeRoutineTimes({ ...settings.routineTimes, ...patch.routineTimes })
          : sanitizeRoutineTimes(settings.routineTimes),
      };
      const next = sanitizeUserSettings(merged);
      setSettings(next);
      if (uid) {
        try {
          await saveUserSettings(uid, next);
        } catch {
          // Local setting remains active even if offline
        }
      }
      return next;
    },
    [settings, uid]
  );

  const updateRoutineTimes = useCallback(
    async (routinePatch) => {
      const nextRoutine = sanitizeRoutineTimes({
        ...settings.routineTimes,
        ...routinePatch,
      });
      return updateSettings({ routineTimes: nextRoutine });
    },
    [settings.routineTimes, updateSettings]
  );

  const updatePrivacy = useCallback(
    async (patch) => {
      const next = sanitizePrivacySettings({ ...privacy, ...patch });
      setPrivacy(next);
      if (uid) {
        try {
          await savePrivacySettings(uid, next);
        } catch {
          // Non-fatal offline fallback
        }
      }
      return next;
    },
    [privacy, uid]
  );

  const t = useCallback(
    (key, varsOrFallback = '', maybeFallback = '') =>
      translate(settings.language, key, varsOrFallback, maybeFallback),
    [settings.language]
  );

  const value = useMemo(
    () => ({
      settings,
      routineTimes: settings.routineTimes || DEFAULT_ROUTINE_TIMES,
      voiceAlarmEnabled: settings.voiceAlarmEnabled ?? true,
      alarmVoice: settings.alarmVoice || DEFAULT_USER_SETTINGS.alarmVoice,
      privacy,
      resolvedTheme,
      language: settings.language,
      updateSettings,
      updateRoutineTimes,
      updatePrivacy,
      t,
    }),
    [
      settings,
      privacy,
      resolvedTheme,
      updateSettings,
      updateRoutineTimes,
      updatePrivacy,
      t,
    ]
  );

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export function usePreferences() {
  const ctx = useContext(PreferencesContext);
  if (!ctx) {
    return {
      settings: DEFAULT_USER_SETTINGS,
      routineTimes: DEFAULT_ROUTINE_TIMES,
      voiceAlarmEnabled: true,
      alarmVoice: DEFAULT_USER_SETTINGS.alarmVoice,
      privacy: DEFAULT_PRIVACY_SETTINGS,
      resolvedTheme: 'light',
      language: 'en',
      updateSettings: async (p) => sanitizeUserSettings(p),
      updateRoutineTimes: async (p) => sanitizeRoutineTimes(p),
      updatePrivacy: async (p) => sanitizePrivacySettings(p),
      t: (key, varsOrFallback = '', maybeFallback = '') =>
        translate('en', key, varsOrFallback, maybeFallback),
    };
  }
  return ctx;
}
