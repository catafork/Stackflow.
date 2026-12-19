const FIREBASE_AUTH_ERROR_MAP = {
  'auth/email-already-in-use': 'An account with this email address already exists. Please sign in instead.',
  'auth/invalid-email': 'The email address format is invalid.',
  'auth/weak-password': 'Your password is too weak. Please choose at least 8 characters with mixed letters and numbers.',
  'auth/user-not-found': 'No account found with that email address.',
  'auth/wrong-password': 'Incorrect email or password. Please try again.',
  'auth/invalid-credential': 'Invalid email or password. Please check your credentials and try again.',
  'auth/user-disabled': 'This account has been disabled. Please contact Medi Reminder support.',
  'auth/too-many-requests': 'Too many attempts. Please wait a few minutes before trying again.',
  'auth/network-request-failed': 'Network error. Please check your internet connection and try again.',
  'auth/requires-recent-login': 'For your security, please verify your recent login credentials before continuing.',
  'auth/popup-closed-by-user': 'Google sign-in popup was closed before completing sign-in.',
  'auth/popup-blocked': 'Your browser blocked the sign-in popup. Please allow popups for this site and try again.',
  'auth/operation-not-allowed':
    'Email/Password or Google sign-in is not enabled in Firebase Console yet. Open Firebase Console → Authentication → Sign-in method and enable both Email/Password and Google.',
  'auth/configuration-not-found':
    'Firebase Authentication is not set up for this project yet. Open Firebase Console → Authentication → Get started, then enable Email/Password and Google.',
  'auth/unauthorized-domain':
    'This URL domain is not authorized in Firebase Console → Authentication → Settings → Authorized domains.',
  'auth/account-exists-with-different-credential':
    'An account already exists with this email using a different sign-in method. Sign in with your original method first, then link Google in Account Settings.',
  'auth/expired-action-code':
    'This reset or verification link has expired. Please request a fresh link and open only the newest email.',
  'auth/invalid-action-code':
    'This link is invalid or has already been used (requesting a newer email invalidates older links). Please request a fresh link.',
  'auth/credential-already-in-use': 'This Google account is already linked to another Medi Reminder user.',
  'permission-denied':
    'Firestore permission denied. Make sure Cloud Firestore is created and firestore.rules are deployed in Firebase Console.',
};

export function getFriendlyAuthError(error, fallbackMessage = 'Something went wrong. Please try again.') {
  if (!error) return fallbackMessage;
  if (error.code && FIREBASE_AUTH_ERROR_MAP[error.code]) {
    return FIREBASE_AUTH_ERROR_MAP[error.code];
  }
  return error.message || fallbackMessage;
}
