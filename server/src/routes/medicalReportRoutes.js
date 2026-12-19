import { Router } from 'express';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb, adminStorage, hasAdminCredentials } from '../config/firebaseAdmin.js';
import { requireVerifiedEmail, verifyFirebaseToken } from '../middleware/authMiddleware.js';
import { MEDICAL_REPORT_CATEGORIES } from '../utils/aiMedicalValidation.js';

const router = Router();

function requireAdminDb(res) {
  if (!hasAdminCredentials || !adminDb) {
    res.status(503).json({
      error: 'Server Admin SDK credentials are not configured.',
      code: 'ADMIN_SDK_UNCONFIGURED',
    });
    return false;
  }
  return true;
}

async function canAccessMedicalReports(ownerId, actorUid, requireUpload = false) {
  if (ownerId === actorUid) return true;

  const direct = await adminDb
    .collection('patientAccess')
    .doc(`${ownerId}_${actorUid}`)
    .get();
  if (direct.exists) {
    const d = direct.data();
    if (d?.accessStatus === 'active') {
      if (requireUpload) return Boolean(d?.permissions?.uploadMedicalReports);
      return Boolean(d?.permissions?.viewMedicalReports || d?.permissions?.uploadMedicalReports);
    }
  }

  if (!requireUpload) {
    const reverse = await adminDb
      .collection('patientAccess')
      .doc(`${actorUid}_${ownerId}`)
      .get();
    if (reverse.exists) {
      const r = reverse.data();
      if (r?.accessStatus === 'active' && Boolean(r?.permissions?.viewMedicalReports)) {
        return true;
      }
    }
  }

  return false;
}

router.get('/', verifyFirebaseToken, requireVerifiedEmail, async (req, res, next) => {
  try {
    if (!requireAdminDb(res)) return;
    const ownerId = String(req.query.ownerId || req.user.uid).trim();
    const allowed = await canAccessMedicalReports(ownerId, req.user.uid, false);
    if (!allowed) {
      return res.status(403).json({
        error: 'You do not have View Medical Reports permission for this profile.',
        code: 'MEDICAL_REPORT_ACCESS_DENIED',
      });
    }

    const snap = await adminDb
      .collection('medicalReports')
      .where('ownerId', '==', ownerId)
      .get();

    const reports = snap.docs
      .map((d) => ({ reportId: d.id, ...d.data() }))
      .sort((a, b) => String(b.reportDate || '').localeCompare(String(a.reportDate || '')));

    res.json({ reports });
  } catch (error) {
    next(error);
  }
});

router.patch('/:reportId', verifyFirebaseToken, requireVerifiedEmail, async (req, res, next) => {
  try {
    if (!requireAdminDb(res)) return;
    const ref = adminDb.collection('medicalReports').doc(req.params.reportId);
    const snap = await ref.get();
    if (!snap.exists) {
      return res.status(404).json({ error: 'Medical report not found.', code: 'NOT_FOUND' });
    }

    const data = snap.data();
    const allowed = await canAccessMedicalReports(data.ownerId, req.user.uid, true);
    if (!allowed) {
      return res.status(403).json({
        error: 'You do not have permission to edit this medical report.',
        code: 'FORBIDDEN',
      });
    }

    const updates = {};
    if (typeof req.body?.title === 'string' && req.body.title.trim().length >= 2) {
      updates.title = req.body.title.trim().slice(0, 160);
    }
    if (typeof req.body?.category === 'string' && MEDICAL_REPORT_CATEGORIES.includes(req.body.category)) {
      updates.category = req.body.category;
    }
    if (typeof req.body?.description === 'string') {
      updates.description = req.body.description.trim().slice(0, 600);
    }
    if (typeof req.body?.reportDate === 'string') {
      updates.reportDate = req.body.reportDate.trim().slice(0, 40);
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ error: 'No valid metadata updates provided.', code: 'VALIDATION_ERROR' });
    }

    updates.updatedAt = FieldValue.serverTimestamp();
    await ref.update(updates);
    const updated = await ref.get();
    res.json({ report: updated.data() });
  } catch (error) {
    next(error);
  }
});

/**
 * Owner-only consistent deletion of medical report metadata, processing logs, and Storage file.
 */
router.delete('/:reportId', verifyFirebaseToken, requireVerifiedEmail, async (req, res, next) => {
  try {
    if (!requireAdminDb(res)) return;
    const ref = adminDb.collection('medicalReports').doc(req.params.reportId);
    const snap = await ref.get();
    if (!snap.exists) {
      return res.status(404).json({ error: 'Medical report not found.', code: 'NOT_FOUND' });
    }

    const data = snap.data();
    if (data.ownerId !== req.user.uid) {
      return res.status(403).json({
        error: 'Only the report owner can permanently delete this medical report.',
        code: 'OWNER_ONLY_DELETE',
      });
    }

    const procSnap = await adminDb
      .collection('medicalReportProcessing')
      .where('reportId', '==', req.params.reportId)
      .get();

    const batch = adminDb.batch();
    batch.delete(ref);
    procSnap.forEach((d) => batch.delete(d.ref));
    await batch.commit();

    if (adminStorage && data.storagePath) {
      try {
        await adminStorage.bucket().file(data.storagePath).delete({ ignoreNotFound: true });
      } catch (storageErr) {
        console.warn('Non-fatal medical report storage cleanup warning:', storageErr.message);
      }
    }

    res.json({ message: 'Medical report and stored document deleted.' });
  } catch (error) {
    next(error);
  }
});

export default router;
