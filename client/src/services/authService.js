import {
  applyActionCode,
  browserLocalPersistence,
  browserSessionPersistence,
  confirmPasswordReset,
  createUserWithEmailAndPassword,
  deleteUser,
  EmailAuthProvider,
  linkWithPopup,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  updateProfile,
  verifyPasswordResetCode,
} from 'firebase/auth';
import { auth, googleProvider } from '../firebase/firebaseConfig';
import { apiService } from './apiService';
import {
  createUserProfile,
  deleteUserRecordsClient,
  getUserProfile,
  syncEmailVerifiedFlag,
} from './userService';

export async function applyAuthPersistence(rememberMe = true) {
  const mode = rememberMe ? browserLocalPersistence : browserSessionPersistence;
  await setPersistence(auth, mode);
}

export async function registerWithEmail(formValues) {
  await applyAuthPersistence(true);
  const credential = await createUserWithEmailAndPassword(
    auth,
    formValues.email.trim(),
    formValues.password
  );

  const user = credential.user;

  let profile;
  try {
    await updateProfile(user, { displayName: formValues.fullName.trim() });

    profile = await createUserProfile(user.uid, {
      ...formValues,
      email: user.email,
      emailVerified: user.emailVerified,
      authProvider: 'password',
    });
  } catch (error) {
    // Prevent orphaned Auth accounts if Firestore profile creation fails
    try {
      await deleteUser(user);
    } catch {
      // Ignore cleanup failure if user requires re-auth
    }
    throw error;
  }

  let verificationEmailSent = true;
  try {
    await sendEmailVerification(user);
  } catch {
    verificationEmailSent = false;
  }

  return { user, profile, verificationEmailSent };
}

export async function loginWithEmail(email, password, rememberMe = true) {
  await applyAuthPersistence(rememberMe);
  const credential = await signInWithEmailAndPassword(auth, email.trim(), password);
  const user = credential.user;
  await ensureFreshVerifiedToken(user);

  let profile = await getUserProfile(user.uid);
  if (profile && user.emailVerified && !profile.emailVerified) {
    // Sync verification flag in background so login redirects immediately
    syncEmailVerifiedFlag(user.uid, true).catch(() => {});
    profile = { ...profile, emailVerified: true };
  }

  return { user, profile };
}

export async function continueWithGoogle(rememberMe = true) {
  await applyAuthPersistence(rememberMe);
  const result = await signInWithPopup(auth, googleProvider);
  const user = result.user;
  await ensureFreshVerifiedToken(user);

  let profile = await getUserProfile(user.uid);
  if (profile && user.emailVerified && !profile.emailVerified) {
    syncEmailVerifiedFlag(user.uid, true).catch(() => {});
    profile = { ...profile, emailVerified: true };
  }

  return {
    user,
    profile,
    isNewUser: !profile,
  };
}

export async function completeGoogleOnboarding(user, formValues) {
  const profile = await createUserProfile(user.uid, {
    ...formValues,
    email: user.email,
    profileImage: user.photoURL || '',
    emailVerified: user.emailVerified,
    authProvider: 'google.com',
  });

  if (formValues.fullName && formValues.fullName.trim() !== user.displayName) {
    await updateProfile(user, { displayName: formValues.fullName.trim() });
  }

  return profile;
}

export async function resendVerificationEmail() {
  if (!auth.currentUser) {
    throw new Error('No authenticated user found.');
  }
  await sendEmailVerification(auth.currentUser);
}

export async function ensureFreshVerifiedToken(user = auth?.currentUser) {
  if (!user) return false;
  try {
    const tokenResult = await user.getIdTokenResult();
    if (user.emailVerified && !tokenResult.claims?.email_verified) {
      await user.getIdToken(true);
    }
    return Boolean(user.emailVerified);
  } catch {
    return Boolean(user.emailVerified);
  }
}

export async function refreshVerificationStatus() {
  if (!auth.currentUser) {
    throw new Error('No authenticated user found.');
  }
  await reload(auth.currentUser);
  const verified = Boolean(auth.currentUser.emailVerified);
  if (verified) {
    // Force-refresh Firebase JWT so Firestore rules immediately see request.auth.token.email_verified == true
    await auth.currentUser.getIdToken(true);
    syncEmailVerifiedFlag(auth.currentUser.uid, true).catch(() => {});
  }
  return verified;
}

export async function sendPasswordReset(email) {
  const cleanEmail = email.trim();
  const continueUrl =
    typeof window !== 'undefined' && window.location?.origin
      ? `${window.location.origin}/login`
      : null;

  if (!continueUrl) {
    await sendPasswordResetEmail(auth, cleanEmail);
    return;
  }

  try {
    await sendPasswordResetEmail(auth, cleanEmail, { url: continueUrl });
  } catch (error) {
    if (
      error?.code === 'auth/unauthorized-continue-uri' ||
      error?.code === 'auth/invalid-continue-uri'
    ) {
      await sendPasswordResetEmail(auth, cleanEmail);
      return;
    }
    throw error;
  }
}

export async function verifyResetCode(oobCode) {
  return verifyPasswordResetCode(auth, oobCode);
}

export async function confirmPasswordResetWithCode(oobCode, newPassword) {
  await confirmPasswordReset(auth, oobCode, newPassword);
}

export async function applyEmailVerificationCode(oobCode) {
  await applyActionCode(auth, oobCode);
  if (auth.currentUser) {
    await reload(auth.currentUser);
    if (auth.currentUser.emailVerified) {
      await syncEmailVerifiedFlag(auth.currentUser.uid, true);
    }
  }
}

export async function reauthenticateCurrentUser(currentPassword) {
  const user = auth.currentUser;
  if (!user) throw new Error('No authenticated user found.');

  const providers = user.providerData.map((p) => p.providerId);
  if (providers.includes('password')) {
    if (!currentPassword) {
      throw new Error('Please enter your current password to verify your identity.');
    }
    const credential = EmailAuthProvider.credential(user.email, currentPassword);
    await reauthenticateWithCredential(user, credential);
  } else if (providers.includes('google.com')) {
    await reauthenticateWithPopup(user, googleProvider);
  } else {
    throw new Error('Unsupported authentication provider for re-authentication.');
  }
}

export async function changeUserPassword(currentPassword, newPassword) {
  const user = auth.currentUser;
  if (!user) throw new Error('No authenticated user found.');

  await reauthenticateCurrentUser(currentPassword);
  await updatePassword(user, newPassword);
}

export async function linkGoogleToAccount() {
  if (!auth.currentUser) throw new Error('No authenticated user found.');
  const result = await linkWithPopup(auth.currentUser, googleProvider);
  return result.user;
}

export async function deleteUserAccount({ currentPassword, role }) {
  const user = auth.currentUser;
  if (!user) throw new Error('No authenticated user found.');

  await reauthenticateCurrentUser(currentPassword);

  const token = await user.getIdToken(true);
  try {
    await apiService.deleteAccountOnServer(token);
    await signOut(auth);
    return;
  } catch (error) {
    if (
      error.code !== 'ADMIN_SDK_UNCONFIGURED' &&
      error.status !== 503 &&
      error.message !== 'Failed to fetch'
    ) {
      throw error;
    }
  }

  // Fallback cleanup when server Admin SDK credentials are not yet configured
  await deleteUserRecordsClient(user.uid, role);
  await deleteUser(user);
}

export async function logoutUser() {
  await signOut(auth);
}
