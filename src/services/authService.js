import {
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db, firebaseConfigError } from '../firebase/config';

const ALLOWED_PUBLIC_ROLES = ['patient', 'family'];
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function ensureFirebaseReady() {
  if (firebaseConfigError || !auth || !db) {
    throw new Error(
      firebaseConfigError || 'Firebase is not configured. Please check your environment settings.'
    );
  }
}

export function mapAuthError(error) {
  if (!error) return 'An unexpected error occurred. Please try again.';

  const code = error.code || '';
  switch (code) {
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Please sign in instead.';
    case 'auth/weak-password':
      return 'Password is too weak. Please use at least 8 characters.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Invalid email or password. Please check your credentials and try again.';
    case 'auth/user-disabled':
      return 'This account has been disabled. Please contact support.';
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Please wait a few minutes and try again.';
    case 'auth/network-request-failed':
    case 'unavailable':
      return 'Network error. Please check your internet connection and try again.';
    case 'permission-denied':
      return 'Permission denied while accessing your account profile. Please try again.';
    case 'profile-creation-failed':
      return 'Your account was created, but we could not save your profile. Please complete your profile to continue.';
    default:
      return error.message || 'Authentication failed. Please try again.';
  }
}

function validateName(name) {
  const trimmed = typeof name === 'string' ? name.trim() : '';
  if (trimmed.length < 2) {
    throw new Error('Please enter your full name (at least 2 characters).');
  }
  if (trimmed.length > 80) {
    throw new Error('Full name must be 80 characters or fewer.');
  }
  return trimmed;
}

function validateEmail(email) {
  const trimmed = typeof email === 'string' ? email.trim() : '';
  if (!trimmed || !EMAIL_REGEX.test(trimmed)) {
    throw new Error('Please enter a valid email address.');
  }
  return trimmed;
}

function validatePassword(password) {
  if (typeof password !== 'string' || password.length < 8) {
    throw new Error('Password must be at least 8 characters long.');
  }
  return password;
}

function validatePublicRole(role) {
  if (!ALLOWED_PUBLIC_ROLES.includes(role)) {
    throw new Error('Please select either Patient or Family Member.');
  }
  return role;
}

export async function registerUser(name, email, password, role) {
  ensureFirebaseReady();

  const trimmedName = validateName(name);
  const trimmedEmail = validateEmail(email);
  validatePassword(password);
  const validatedRole = validatePublicRole(role);

  let credential;
  try {
    credential = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
  } catch (err) {
    throw new Error(mapAuthError(err), { cause: err });
  }

  const firebaseUser = credential.user;

  try {
    await updateProfile(firebaseUser, { displayName: trimmedName });
  } catch {
    // Non-fatal: Firestore profile stores the authoritative name.
  }

  try {
    await setDoc(doc(db, 'users', firebaseUser.uid), {
      uid: firebaseUser.uid,
      name: trimmedName,
      role: validatedRole,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    const wrapped = new Error(
      err?.code === 'permission-denied'
        ? mapAuthError(err)
        : mapAuthError({ code: 'profile-creation-failed' })
    );
    wrapped.code = err?.code || 'profile-creation-failed';
    throw wrapped;
  }

  return firebaseUser;
}

export async function loginUser(email, password) {
  ensureFirebaseReady();

  const trimmedEmail = validateEmail(email);
  if (!password) {
    throw new Error('Please enter your password.');
  }

  try {
    const credential = await signInWithEmailAndPassword(auth, trimmedEmail, password);
    return credential.user;
  } catch (err) {
    throw new Error(mapAuthError(err), { cause: err });
  }
}

export async function resetPassword(email) {
  ensureFirebaseReady();

  const trimmedEmail = validateEmail(email);

  try {
    await sendPasswordResetEmail(auth, trimmedEmail);
  } catch (err) {
    throw new Error(mapAuthError(err), { cause: err });
  }
}

export async function logoutUser() {
  ensureFirebaseReady();

  try {
    await signOut(auth);
  } catch (err) {
    throw new Error(mapAuthError(err), { cause: err });
  }
}

export async function completeUserProfile(name, role) {
  ensureFirebaseReady();

  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('You must be signed in to complete your profile.');
  }

  const trimmedName = validateName(name);
  const validatedRole = validatePublicRole(role);

  const userRef = doc(db, 'users', currentUser.uid);

  try {
    const existingSnap = await getDoc(userRef);
    if (existingSnap.exists()) {
      throw new Error('Your account profile already exists.');
    }

    await setDoc(userRef, {
      uid: currentUser.uid,
      name: trimmedName,
      role: validatedRole,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    if (err.message === 'Your account profile already exists.') {
      throw err;
    }
    throw new Error(mapAuthError(err), { cause: err });
  }

  try {
    await updateProfile(currentUser, { displayName: trimmedName });
  } catch {
    // Non-fatal
  }
}
