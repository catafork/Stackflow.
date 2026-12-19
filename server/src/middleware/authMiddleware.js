import crypto from 'node:crypto';
import { adminDb, hasAdminCredentials, verifyIdToken } from '../config/firebaseAdmin.js';

function safeStringCompare(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const aBuf = Buffer.from(a);
  const bBuf = Buffer.from(b);
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

export async function verifyFirebaseToken(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        error: 'Authentication token is missing. Please sign in again.',
        code: 'AUTH_TOKEN_MISSING',
      });
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      return res.status(401).json({
        error: 'Authentication token is empty.',
        code: 'AUTH_TOKEN_EMPTY',
      });
    }

    const decoded = await verifyIdToken(token);
    req.idToken = token;
    req.user = {
      uid: decoded.uid,
      email: decoded.email || '',
      emailVerified: Boolean(decoded.email_verified),
      role: decoded.role || null,
      authTime: decoded.auth_time || 0,
      signInProvider: decoded.firebase?.sign_in_provider || 'unknown',
      decoded,
    };

    next();
  } catch (error) {
    const status = error.statusCode || 401;
    const message =
      error.code === 'auth/id-token-expired'
        ? 'Your session has expired. Please refresh or sign in again.'
        : error.code === 'auth/id-token-revoked'
          ? 'Your session was revoked. Please sign in again.'
          : status === 503
            ? error.message
            : 'Invalid or expired authentication token.';

    return res.status(status).json({
      error: message,
      code: error.code || 'AUTH_TOKEN_INVALID',
    });
  }
}

export function requireVerifiedEmail(req, res, next) {
  if (!req.user?.emailVerified) {
    return res.status(403).json({
      error: 'Please verify your email address before performing this action.',
      code: 'EMAIL_NOT_VERIFIED',
    });
  }
  next();
}

export async function requireAdmin(req, res, next) {
  try {
    const configuredKey = process.env.ADMIN_API_KEY;
    const providedKey = req.headers['x-admin-api-key'];

    if (configuredKey && typeof providedKey === 'string' && safeStringCompare(providedKey, configuredKey)) {
      req.adminActor = 'api-key-admin';
      return next();
    }

    // Fall back to verified Firebase user with admin custom claim or active Firestore admin role.
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      return res.status(403).json({
        error: 'Administrator authorization is required.',
        code: 'ADMIN_REQUIRED',
      });
    }

    const token = authHeader.slice(7).trim();
    const decoded = await verifyIdToken(token);

    if (decoded.role === 'admin') {
      req.user = { uid: decoded.uid, email: decoded.email || '', role: 'admin' };
      req.adminActor = decoded.uid;
      return next();
    }

    if (hasAdminCredentials && adminDb) {
      const userSnap = await adminDb.collection('users').doc(decoded.uid).get();
      const userData = userSnap.data();
      if (userSnap.exists && userData?.role === 'admin' && userData?.accountStatus === 'active') {
        req.user = { uid: decoded.uid, email: decoded.email || '', role: 'admin' };
        req.adminActor = decoded.uid;
        return next();
      }
    }

    return res.status(403).json({
      error: 'You do not have administrator permissions for this operation.',
      code: 'ADMIN_FORBIDDEN',
    });
  } catch (error) {
    return res.status(401).json({
      error: 'Unable to verify administrator credentials.',
      code: error.code || 'ADMIN_AUTH_FAILED',
    });
  }
}

export function requireRecentAuth(maxAgeSeconds = 600) {
  return (req, res, next) => {
    const now = Math.floor(Date.now() / 1000);
    const authTime = req.user?.authTime || 0;
    if (!authTime || now - authTime > maxAgeSeconds) {
      return res.status(403).json({
        error: 'Recent authentication is required for this sensitive operation. Please verify your credentials again.',
        code: 'RECENT_AUTH_REQUIRED',
      });
    }
    next();
  };
}
