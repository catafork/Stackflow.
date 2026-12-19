import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { auth, db, firebaseConfigError } from '../firebase/config';

const AuthContext = createContext(null);

function mapFirestoreError(err) {
  if (!err) return 'Unable to load your profile right now.';
  const code = err.code || '';
  if (code === 'permission-denied') {
    return 'Access to your profile was denied. Please check your permissions or sign in again.';
  }
  if (code === 'unavailable' || code === 'failed-precondition') {
    return 'Network unavailable. Please check your internet connection and try again.';
  }
  return 'Unable to load your account profile. Please try again.';
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(!firebaseConfigError);
  const [error, setError] = useState(firebaseConfigError);
  const [profileStatus, setProfileStatus] = useState(
    firebaseConfigError ? 'error' : 'loading'
  );

  useEffect(() => {
    if (firebaseConfigError || !auth || !db) {
      return undefined;
    }

    let unsubscribeProfile = null;
    let missingProfileTimer = null;
    let isMounted = true;

    const clearProfileListeners = () => {
      if (missingProfileTimer) {
        clearTimeout(missingProfileTimer);
        missingProfileTimer = null;
      }
      if (unsubscribeProfile) {
        unsubscribeProfile();
        unsubscribeProfile = null;
      }
    };

    const unsubscribeAuth = onAuthStateChanged(
      auth,
      (firebaseUser) => {
        if (!isMounted) return;

        clearProfileListeners();

        if (!firebaseUser) {
          setUser(null);
          setProfile(null);
          setError(null);
          setProfileStatus('idle');
          setLoading(false);
          return;
        }

        setUser(firebaseUser);
        setProfile(null);
        setError(null);
        setProfileStatus('loading');
        setLoading(true);

        const userDocRef = doc(db, 'users', firebaseUser.uid);

        unsubscribeProfile = onSnapshot(
          userDocRef,
          (snapshot) => {
            if (!isMounted) return;

            if (snapshot.exists()) {
              if (missingProfileTimer) {
                clearTimeout(missingProfileTimer);
                missingProfileTimer = null;
              }
              setProfile({ uid: snapshot.id, ...snapshot.data() });
              setError(null);
              setProfileStatus('loaded');
              setLoading(false);
            } else {
              // Brief grace period avoids flashing /complete-profile during registration
              // while setDoc(users/{uid}) is still in flight.
              if (!missingProfileTimer) {
                missingProfileTimer = setTimeout(() => {
                  if (!isMounted) return;
                  setProfile(null);
                  setProfileStatus('missing');
                  setLoading(false);
                }, 1200);
              }
            }
          },
          (snapshotError) => {
            if (!isMounted) return;
            if (missingProfileTimer) {
              clearTimeout(missingProfileTimer);
              missingProfileTimer = null;
            }
            setProfile(null);
            setError(mapFirestoreError(snapshotError));
            setProfileStatus('error');
            setLoading(false);
          }
        );
      },
      (authError) => {
        if (!isMounted) return;
        clearProfileListeners();
        setUser(null);
        setProfile(null);
        setError(authError?.message || 'Authentication check failed.');
        setProfileStatus('error');
        setLoading(false);
      }
    );

    return () => {
      isMounted = false;
      clearProfileListeners();
      unsubscribeAuth();
    };
  }, []);

  const logout = useCallback(async () => {
    if (!auth) {
      setUser(null);
      setProfile(null);
      setProfileStatus('idle');
      return;
    }
    await signOut(auth);
    setUser(null);
    setProfile(null);
    setError(null);
    setProfileStatus('idle');
  }, []);

  const value = {
    user,
    profile,
    loading,
    error,
    profileStatus,
    logout,
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

export default AuthContext;
