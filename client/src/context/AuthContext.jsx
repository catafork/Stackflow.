import { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, isFirebaseConfigured } from '../firebase/firebaseConfig';
import { ensureFreshVerifiedToken } from '../services/authService';
import { getUserProfile, syncEmailVerifiedFlag } from '../services/userService';
import { getFriendlyAuthError } from '../utils/authErrors';
import { clearRequestCache } from '../utils/requestCache';

export const AuthContext = createContext(null);

const ACCESSIBILITY_KEY = 'medi_alarm_accessibility';

function loadAccessibilityPrefs() {
  try {
    const raw = localStorage.getItem(ACCESSIBILITY_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // Ignore storage read issues
  }
  return { largeText: false, highContrast: false };
}

export function AuthProvider({ children }) {
  const [firebaseUser, setFirebaseUser] = useState(null);
  const [authRevision, setAuthRevision] = useState(0);
  const [pendingAuthFlow, setPendingAuthFlowState] = useState(false);
  const [userProfile, setUserProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState('');
  const [accessibility, setAccessibility] = useState(loadAccessibilityPrefs);

  const pendingAuthFlowRef = useRef(false);
  const hydratedUidRef = useRef(null);
  const initializedRef = useRef(false);

  const setPendingAuthFlow = useCallback((flag) => {
    pendingAuthFlowRef.current = Boolean(flag);
    setPendingAuthFlowState(Boolean(flag));
  }, []);

  // Visual accessibility attributes (theme, font-size, high-contrast, reduced-motion, lang)
  // are applied centrally by PreferencesProvider; AuthContext retains lightweight local fallback.
  useEffect(() => {
    try {
      localStorage.setItem(ACCESSIBILITY_KEY, JSON.stringify(accessibility));
    } catch {
      // Ignore storage write issues
    }
  }, [accessibility]);

  const loadUserData = useCallback(async (user) => {
    if (!user) {
      hydratedUidRef.current = null;
      setUserProfile(null);
      setAuthError('');
      return null;
    }

    try {
      await ensureFreshVerifiedToken(user);
      let profile = await getUserProfile(user.uid);
      if (profile && user.emailVerified && !profile.emailVerified) {
        syncEmailVerifiedFlag(user.uid, true).catch(() => {});
        profile = { ...profile, emailVerified: true };
      }

      hydratedUidRef.current = user.uid;
      setUserProfile(profile);
      setAuthError('');
      return profile;
    } catch (error) {
      console.error('Failed to load user profile:', error);
      setAuthError(
        getFriendlyAuthError(
          error,
          'Unable to load your account profile from Cloud Firestore. Please check your connection and try again.'
        )
      );
      return null;
    }
  }, []);

  /**
   * Immediately hydrates AuthContext with already-fetched/created user & profile data
   * so login, signup, and profile completion redirect immediately with zero redundant round-trips.
   */
  const hydrateAuthState = useCallback((user, profile) => {
    hydratedUidRef.current = user?.uid || null;
    setFirebaseUser(user || null);
    setUserProfile(profile ?? null);
    setAuthError('');
    setLoading(false);
    setAuthRevision((v) => v + 1);
  }, []);

  useEffect(() => {
    if (!isFirebaseConfigured || !auth) {
      setLoading(false);
      return undefined;
    }

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);

      if (!user) {
        clearRequestCache();
        hydratedUidRef.current = null;
        setUserProfile(null);
        setAuthError('');
        initializedRef.current = true;
        setLoading(false);
        return;
      }

      if (pendingAuthFlowRef.current) {
        initializedRef.current = true;
        setLoading(false);
        return;
      }

      if (hydratedUidRef.current === user.uid) {
        initializedRef.current = true;
        setLoading(false);
        return;
      }

      if (!initializedRef.current) {
        setLoading(true);
      }
      await loadUserData(user);
      initializedRef.current = true;
      setLoading(false);
    });

    return () => unsubscribe();
  }, [loadUserData]);

  const refreshProfile = useCallback(
    async ({ reloadAuth = true } = {}) => {
      if (!auth?.currentUser) return null;
      if (reloadAuth) {
        await auth.currentUser.reload();
      }
      setFirebaseUser(auth.currentUser);
      setAuthRevision((v) => v + 1);
      await loadUserData(auth.currentUser);
      return auth.currentUser;
    },
    [loadUserData]
  );

  const toggleAccessibility = useCallback((key) => {
    setAccessibility((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const value = useMemo(
    () => ({
      firebaseUser,
      authRevision,
      pendingAuthFlow,
      setPendingAuthFlow,
      emailVerified: Boolean(firebaseUser?.emailVerified),
      userProfile,
      setUserProfile,
      pharmacistApplication: null,
      loading,
      authError,
      hydrateAuthState,
      refreshProfile,
      accessibility,
      toggleAccessibility,
      isAuthenticated: Boolean(firebaseUser),
    }),
    [
      firebaseUser,
      authRevision,
      pendingAuthFlow,
      setPendingAuthFlow,
      userProfile,
      loading,
      authError,
      hydrateAuthState,
      refreshProfile,
      accessibility,
      toggleAccessibility,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
