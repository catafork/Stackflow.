import { Router } from 'express';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb, adminStorage, hasAdminCredentials } from '../config/firebaseAdmin.js';
import { requireRecentAuth, verifyFirebaseToken } from '../middleware/authMiddleware.js';
import {
  pickAllowedProfileUpdates,
  sanitizeText,
  validateOnboardingPayload,
} from '../utils/validation.js';

const router = Router();

/**
 * Creates a user's initial Firestore profile safely (blocks privileged roles and self-approval).
 */
router.post('/onboarding', verifyFirebaseToken, async (req, res, next) => {
  try {
    if (!hasAdminCredentials || !adminDb) {
      return res.status(503).json({
        error: 'Server Admin SDK credentials are not configured.',
        code: 'ADMIN_SDK_UNCONFIGURED',
      });
    }

    const { valid, errors } = validateOnboardingPayload(req.body);
    if (!valid) {
      return res.status(400).json({
        error: 'Please correct the highlighted fields.',
        code: 'VALIDATION_ERROR',
        errors,
      });
    }

    const uid = req.user.uid;
    const userRef = adminDb.collection('users').doc(uid);
    const existing = await userRef.get();
    if (existing.exists) {
      return res.status(409).json({
        error: 'User profile already exists.',
        code: 'PROFILE_EXISTS',
        profile: existing.data(),
      });
    }

    const profileTag = req.body.profileTag || req.body.role || 'patient';

    const baseProfile = {
      userId: uid,
      fullName: sanitizeText(req.body.fullName, 120),
      email: req.user.email || sanitizeText(req.body.email, 160),
      phoneNumber: sanitizeText(req.body.phoneNumber, 30),
      profileImage: sanitizeText(req.body.profileImage || req.user.decoded?.picture || '', 500),
      profileTag,
      role: profileTag,
      accountStatus: 'active',
      emailVerified: Boolean(req.user.emailVerified),
      authProvider: req.user.signInProvider || 'password',
      dateOfBirth: sanitizeText(req.body.dateOfBirth, 20),
      emergencyContact: sanitizeText(req.body.emergencyContact, 120),
      address: sanitizeText(req.body.address, 250),
      relationship: sanitizeText(req.body.relationship, 60),
      pharmacyName: sanitizeText(req.body.pharmacyName, 140),
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };

    await userRef.set(baseProfile);

    const saved = await userRef.get();
    return res.status(201).json({
      message: 'Profile created successfully.',
      profile: saved.data(),
    });
  } catch (error) {
    next(error);
  }
});

/**
 * Updates allowed profile fields for the signed-in user (never role or status).
 */
router.patch('/profile', verifyFirebaseToken, async (req, res, next) => {
  try {
    if (!hasAdminCredentials || !adminDb) {
      return res.status(503).json({
        error: 'Server Admin SDK credentials are not configured.',
        code: 'ADMIN_SDK_UNCONFIGURED',
      });
    }

    const uid = req.user.uid;
    const userRef = adminDb.collection('users').doc(uid);
    const snap = await userRef.get();
    if (!snap.exists) {
      return res.status(404).json({ error: 'Profile not found.', code: 'PROFILE_NOT_FOUND' });
    }

    const updates = pickAllowedProfileUpdates(req.body);
    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ error: 'No valid editable fields provided.', code: 'NO_VALID_UPDATES' });
    }

    updates.updatedAt = FieldValue.serverTimestamp();
    await userRef.update(updates);

    const updated = await userRef.get();
    res.json({ message: 'Profile updated.', profile: updated.data() });
  } catch (error) {
    next(error);
  }
});

/**
 * Revokes Firebase refresh tokens across all other sessions for the signed-in user.
 */
router.post('/revoke-sessions', verifyFirebaseToken, async (req, res, next) => {
  try {
    if (!hasAdminCredentials || !adminAuth) {
      return res.status(503).json({
        error: 'Server Admin SDK credentials are not configured.',
        code: 'ADMIN_SDK_UNCONFIGURED',
      });
    }

    await adminAuth.revokeRefreshTokens(req.user.uid);
    res.json({
      message: 'All other active sessions have been revoked.',
      revokedAt: new Date().toISOString(),
    });
  } catch (error) {
    next(error);
  }
});

/**
 * Deletes all user records and Firebase Auth account after recent authentication verification.
 */
router.delete('/account', verifyFirebaseToken, requireRecentAuth(600), async (req, res, next) => {
  try {
    if (!hasAdminCredentials || !adminDb || !adminAuth) {
      return res.status(503).json({
        error: 'Server Admin SDK credentials are not configured.',
        code: 'ADMIN_SDK_UNCONFIGURED',
      });
    }

    const uid = req.user.uid;
    const batch = adminDb.batch();

    batch.delete(adminDb.collection('users').doc(uid));
    batch.delete(adminDb.collection('pharmacistApplications').doc(uid));
    batch.delete(adminDb.collection('userSettings').doc(uid));
    batch.delete(adminDb.collection('privacySettings').doc(uid));
    batch.delete(adminDb.collection('notificationPreferences').doc(uid));
    batch.delete(adminDb.collection('reminderPreferences').doc(uid));

    const [patientConns, familyConns, ownedAccess, grantedAccess, invites, emergencyContacts] =
      await Promise.all([
        adminDb.collection('careConnections').where('patientId', '==', uid).get(),
        adminDb.collection('careConnections').where('familyId', '==', uid).get(),
        adminDb.collection('patientAccess').where('ownerId', '==', uid).get(),
        adminDb.collection('patientAccess').where('granteeId', '==', uid).get(),
        adminDb.collection('careInvites').where('patientId', '==', uid).get(),
        adminDb.collection('emergencyContacts').where('ownerId', '==', uid).get(),
      ]);

    patientConns.forEach((docSnap) => batch.delete(docSnap.ref));
    familyConns.forEach((docSnap) => batch.delete(docSnap.ref));
    ownedAccess.forEach((docSnap) => batch.delete(docSnap.ref));
    grantedAccess.forEach((docSnap) => batch.delete(docSnap.ref));
    invites.forEach((docSnap) => batch.delete(docSnap.ref));
    emergencyContacts.forEach((docSnap) => batch.delete(docSnap.ref));

    await batch.commit();

    if (adminStorage) {
      try {
        await adminStorage.bucket().deleteFiles({ prefix: `profilePictures/${uid}/` });
      } catch (storageError) {
        console.warn('Non-fatal storage cleanup warning:', storageError.message);
      }
    }

    await adminAuth.deleteUser(uid);
    res.json({ message: 'Your account and associated records have been permanently deleted.' });
  } catch (error) {
    next(error);
  }
});

export default router;
