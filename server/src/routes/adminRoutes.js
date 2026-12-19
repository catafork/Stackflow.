import { Router } from 'express';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb, hasAdminCredentials } from '../config/firebaseAdmin.js';
import { requireAdmin } from '../middleware/authMiddleware.js';
import { PHARMACIST_REVIEW_STATUSES, sanitizeText, USER_ACCOUNT_STATUSES } from '../utils/validation.js';

const router = Router();

router.use(requireAdmin);

/**
 * Lists pharmacist verification applications (optionally filtered by ?status=pending).
 */
router.get('/pharmacist-applications', async (req, res, next) => {
  try {
    if (!hasAdminCredentials || !adminDb) {
      return res.status(503).json({
        error: 'Server Admin SDK credentials are required to list applications.',
        code: 'ADMIN_SDK_UNCONFIGURED',
      });
    }

    const statusFilter = sanitizeText(req.query.status, 30);
    let query = adminDb.collection('pharmacistApplications');
    if (statusFilter && PHARMACIST_REVIEW_STATUSES.includes(statusFilter)) {
      query = query.where('verificationStatus', '==', statusFilter);
    }

    const snapshot = await query.get();
    const applications = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
    res.json({ applications });
  } catch (error) {
    next(error);
  }
});

/**
 * Approves, rejects, or suspends a pharmacist application through a trusted admin process.
 */
router.patch('/pharmacist-applications/:userId', async (req, res, next) => {
  try {
    if (!hasAdminCredentials || !adminDb || !adminAuth) {
      return res.status(503).json({
        error: 'Server Admin SDK credentials are required for pharmacist approvals.',
        code: 'ADMIN_SDK_UNCONFIGURED',
      });
    }

    const { userId } = req.params;
    const status = sanitizeText(req.body?.status, 30);
    const reviewNotes = sanitizeText(req.body?.reviewNotes, 400);

    if (!PHARMACIST_REVIEW_STATUSES.includes(status)) {
      return res.status(400).json({
        error: `Status must be one of: ${PHARMACIST_REVIEW_STATUSES.join(', ')}.`,
        code: 'INVALID_STATUS',
      });
    }

    const userRef = adminDb.collection('users').doc(userId);
    const appRef = adminDb.collection('pharmacistApplications').doc(userId);
    const userSnap = await userRef.get();

    if (!userSnap.exists) {
      return res.status(404).json({ error: 'Pharmacist user profile not found.', code: 'USER_NOT_FOUND' });
    }

    const batch = adminDb.batch();
    batch.update(userRef, {
      accountStatus: status,
      verificationStatus: status,
      reviewNotes,
      updatedAt: FieldValue.serverTimestamp(),
    });

    batch.set(
      appRef,
      {
        applicationId: userId,
        userId,
        verificationStatus: status,
        reviewNotes,
        reviewedBy: req.adminActor,
        reviewedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    await batch.commit();
    await adminAuth.setCustomUserClaims(userId, { role: 'pharmacist', accountStatus: status });

    res.json({
      message: `Pharmacist account updated to '${status}'.`,
      userId,
      status,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * Updates general user account status (e.g., suspend or reactivate).
 */
router.patch('/users/:userId/status', async (req, res, next) => {
  try {
    if (!hasAdminCredentials || !adminDb || !adminAuth) {
      return res.status(503).json({
        error: 'Server Admin SDK credentials are required.',
        code: 'ADMIN_SDK_UNCONFIGURED',
      });
    }

    const { userId } = req.params;
    const accountStatus = sanitizeText(req.body?.accountStatus, 30);
    const restrictionReason = sanitizeText(req.body?.reason, 300);

    if (!USER_ACCOUNT_STATUSES.includes(accountStatus)) {
      return res.status(400).json({ error: 'Invalid accountStatus value.', code: 'INVALID_STATUS' });
    }

    const userRef = adminDb.collection('users').doc(userId);
    const snap = await userRef.get();
    if (!snap.exists) {
      return res.status(404).json({ error: 'User not found.', code: 'USER_NOT_FOUND' });
    }

    await userRef.update({
      accountStatus,
      restrictionReason,
      updatedAt: FieldValue.serverTimestamp(),
    });

    await adminAuth.updateUser(userId, { disabled: accountStatus === 'suspended' });
    res.json({ message: `User account status set to '${accountStatus}'.`, userId, accountStatus });
  } catch (error) {
    next(error);
  }
});

export default router;
