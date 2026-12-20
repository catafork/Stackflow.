import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, '../..');

function loadServiceAccount() {
  if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    try {
      return JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
    } catch (error) {
      console.error('Invalid FIREBASE_SERVICE_ACCOUNT_JSON:', error.message);
      return null;
    }
  }

  if (process.env.FIREBASE_SERVICE_ACCOUNT_PATH) {
    const resolved = path.isAbsolute(process.env.FIREBASE_SERVICE_ACCOUNT_PATH)
      ? process.env.FIREBASE_SERVICE_ACCOUNT_PATH
      : path.resolve(serverRoot, process.env.FIREBASE_SERVICE_ACCOUNT_PATH);

    if (fs.existsSync(resolved)) {
      try {
        return JSON.parse(fs.readFileSync(resolved, 'utf8'));
      } catch (error) {
        console.error('Failed to read FIREBASE_SERVICE_ACCOUNT_PATH:', error.message);
        return null;
      }
    }
  }

  return null;
}

const serviceAccount = loadServiceAccount();
const projectId = process.env.FIREBASE_PROJECT_ID || serviceAccount?.project_id || '';
const storageBucket = process.env.FIREBASE_STORAGE_BUCKET || (projectId ? `${projectId}.firebasestorage.app` : undefined);

export const hasAdminCredentials = Boolean(serviceAccount);
const localFirestore = projectId === 'demo-stackflow' &&
  process.env.FIRESTORE_EMULATOR_HOST === '127.0.0.1:18080';

let adminApp = null;
if (getApps().length > 0) {
  adminApp = getApps()[0];
} else if (serviceAccount) {
  adminApp = initializeApp({
    credential: cert(serviceAccount),
    projectId,
    storageBucket,
  });
} else if (projectId) {
  // Allows Firebase ID token signature verification against Google's public JWKS
  // even before a service account JSON is supplied.
  adminApp = initializeApp({
    projectId,
    storageBucket,
  });
}

export { adminApp };
export const adminAuth = adminApp ? getAuth(adminApp) : null;
export const adminDb = adminApp && (hasAdminCredentials || localFirestore) ? getFirestore(adminApp) : null;
export const adminStorage = adminApp && hasAdminCredentials ? getStorage(adminApp) : null;

export async function verifyIdToken(token) {
  if (!adminAuth) {
    const error = new Error('Firebase project ID is not configured on the server.');
    error.statusCode = 503;
    throw error;
  }
  return adminAuth.verifyIdToken(token, hasAdminCredentials);
}
