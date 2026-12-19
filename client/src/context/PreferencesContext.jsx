import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { translate } from '../i18n/translations';
import {
  DEFAULT_USER_SETTINGS,
  sanitizeUserSettings,
  saveUserSettings,
  subscribeToUserSettings,
} from '../services/userSettingsService';
import { useAuth } from '../hooks/useAuth';

const STORAGE_KEY = 'medi_alarm_user_settings';

function readLocalSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return sanitizeUserSettings(JSON.parse(raw));
  } catch {
    // Ignore storage issues
  }
  return { ...DEFAULT_USER_SETTINGS };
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

  // Synchronize settings live from Firestore `userSettings/{uid}` across devices
  useEffect(() => {
    if (!uid) return undefined;
    return subscribeToUserSettings(
      uid,
      (remoteSettings) => {
        setSettings(remoteSettings);
      },
      () => {}
    );
  }, [uid]);

  const resolvedTheme = settings.theme === 'system' ? systemTheme : settings.theme;

  // Apply theme, font scale, high contrast, reduced motion, and language to <html>
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', resolvedTheme);
    root.setAttribute('data-font-size', settings.fontSize);
    root.setAttribute('data-large-text', String(settings.fontSize === 'large' || settings.fontSize === 'xlarge'));
    root.setAttribute('data-high-contrast', String(settings.highContrast));
    root.setAttribute('data-reduced-motion', String(settings.reducedMotion));
    root.setAttribute('lang', settings.language);

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage write errors
    }
  }, [settings, resolvedTheme]);

  const updateSettings = useCallback(
    async (patch) => {
      const next = sanitizeUserSettings({ ...settings, ...patch });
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

  const t = useCallback(
    (key, fallback = '') => translate(settings.language, key, fallback),
    [settings.language]
  );

  const value = useMemo(
    () => ({
      settings,
      resolvedTheme,
      language: settings.language,
      updateSettings,
      t,
    }),
    [settings, resolvedTheme, updateSettings, t]
  );

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export function usePreferences() {
  const ctx = useContext(PreferencesContext);
  if (!ctx) {
    return {
      settings: DEFAULT_USER_SETTINGS,
      resolvedTheme: 'light',
      language: 'en',
      updateSettings: async (p) => sanitizeUserSettings(p),
      t: (key, fallback = '') => translate('en', key, fallback),
    };
  }
  return ctx;
}
