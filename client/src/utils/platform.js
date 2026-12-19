/**
 * Platform detection helpers for Medi Reminder.
 *
 * Ensures Web-only surfaces (such as the Pharmacist Dashboard) are strictly unavailable
 * inside Android APK / Capacitor / Cordova / Android WebView wrappers, while mobile-ready
 * features (such as Medicine Import via QR Scan or 6-Digit Code) work on both Web and APK.
 */

export function isNativeMobileApp(
  env = typeof import.meta !== 'undefined' ? import.meta.env : {},
  win = typeof window !== 'undefined' ? window : null,
  nav = typeof navigator !== 'undefined' ? navigator : null
) {
  const platformFlag = String(env?.VITE_APP_PLATFORM || '').trim().toLowerCase();
  if (
    platformFlag === 'apk' ||
    platformFlag === 'android' ||
    platformFlag === 'native' ||
    platformFlag === 'mobile_app' ||
    String(env?.VITE_IS_NATIVE_APP || '').trim().toLowerCase() === 'true'
  ) {
    return true;
  }

  if (win) {
    try {
      if (typeof win.Capacitor?.isNativePlatform === 'function' && win.Capacitor.isNativePlatform()) {
        return true;
      }
      if (win.Capacitor?.platform && win.Capacitor.platform !== 'web') {
        return true;
      }
      if (win.cordova || win.ReactNativeWebView || win.AndroidInterface || win.MediReminderAPK) {
        return true;
      }
    } catch {
      // Ignore restricted window properties
    }
  }

  const ua = String(nav?.userAgent || '');
  if (/MediReminderAPK/i.test(ua) || /;\s*wv\)/i.test(ua)) {
    return true;
  }

  return false;
}

export function isPharmacistProfileTag(userProfile) {
  if (!userProfile) return false;
  const tag = String(userProfile.profileTag || userProfile.role || '').trim().toLowerCase();
  return tag === 'pharmacist';
}

/**
 * Pharmacist Dashboard is available ONLY on web (never in Android APK) and ONLY for users
 * whose editable profile tag is set to Pharmacist.
 * Note: The Pharmacist profile tag is an editable label only and NEVER grants automatic access
 * to another user's medical records.
 */
export function canAccessPharmacistDashboard(
  userProfile,
  env = typeof import.meta !== 'undefined' ? import.meta.env : {},
  win = typeof window !== 'undefined' ? window : null,
  nav = typeof navigator !== 'undefined' ? navigator : null
) {
  if (isNativeMobileApp(env, win, nav)) return false;
  return isPharmacistProfileTag(userProfile);
}
