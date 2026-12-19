import { Router } from 'express';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb, hasAdminCredentials } from '../config/firebaseAdmin.js';
import { requireVerifiedEmail, verifyFirebaseToken } from '../middleware/authMiddleware.js';
import { checkUserPermission } from '../utils/accessControl.js';
import {
  filterProfileForConnectedUser,
  PATIENT_STATUSES,
  pickPatientSelfUpdates,
  validatePatientPayload,
} from '../utils/patientValidation.js';
import { sanitizeText } from '../utils/validation.js';

const router = Router();

router.use(verifyFirebaseToken, requireVerifiedEmail);

function ensureAdminSdk(res) {
  if (!hasAdminCredentials || !adminDb) {
    res.status(503).json({
      error: 'Server Admin SDK credentials are not configured.',
      code: 'ADMIN_SDK_UNCONFIGURED',
    });
    return false;
  }
  return true;
}

function isTokenAdmin(req) {
  return req.user?.role === 'admin';
}

/**
 * GET /api/patients
 * Returns the caller's own care profile plus any connected users who granted active access.
 * Authorization is based strictly on ownership and patientAccess — never on profile tags.
 */
router.get('/', async (req, res, next) => {
  try {
    if (!ensureAdminSdk(res)) return;

    const uid = req.user.uid;
    const limitNum = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);

    if (isTokenAdmin(req)) {
      const snap = await adminDb.collection('patients').limit(limitNum).get();
      return res.json({ patients: snap.docs.map((d) => ({ id: d.id, ...d.data() })) });
    }

    const results = [];
    const ownSnap = await adminDb.collection('patients').doc(uid).get();
    if (ownSnap.exists) {
      results.push({ id: ownSnap.id, ...ownSnap.data(), isOwner: true });
    }

    const accessSnap = await adminDb
      .collection('patientAccess')
      .where('granteeId', '==', uid)
      .get();

    for (const accessDoc of accessSnap.docs) {
      const accessData = accessDoc.data();
      if (accessData.accessStatus !== 'active') continue;
      const ownerId = accessData.ownerId || accessData.patientId;
      if (!ownerId || ownerId === uid) continue;
      const ownerProfileSnap = await adminDb.collection('patients').doc(ownerId).get();
      if (ownerProfileSnap.exists) {
        results.push(filterProfileForConnectedUser(ownerProfileSnap.data(), accessData));
      } else {
        results.push(
          filterProfileForConnectedUser(
            {
              patientId: ownerId,
              userId: ownerId,
              fullName: accessData.ownerName || 'Connected User',
              email: accessData.ownerEmail || '',
              status: 'active',
            },
            accessData
          )
        );
      }
    }

    return res.json({ patients: results.slice(0, limitNum) });
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/patients
 * Any verified active user can create or initialize their own care profile (patients/{uid}).
 */
router.post('/', async (req, res, next) => {
  try {
    if (!ensureAdminSdk(res)) return;

    const ownerId = req.user.uid;
    const { valid, errors, sanitized } = validatePatientPayload(req.body, { isUpdate: false });
    if (!valid) {
      return res.status(400).json({
        error: 'Please correct the highlighted profile fields.',
        code: 'VALIDATION_ERROR',
        errors,
      });
    }

    const patientRef = adminDb.collection('patients').doc(ownerId);
    await patientRef.set(
      {
        patientId: ownerId,
        userId: ownerId,
        ...sanitized,
        status: 'active',
        createdBy: ownerId,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    const created = await patientRef.get();
    res.status(201).json({
      message: 'Care profile saved successfully.',
      patient: { id: created.id, ...created.data() },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/patients/:patientId
 * Returns own care profile OR connected user's profile filtered by their granted permissions.
 */
router.get('/:patientId', async (req, res, next) => {
  try {
    if (!ensureAdminSdk(res)) return;

    const ownerId = sanitizeText(req.params.patientId, 128);
    const patientSnap = await adminDb.collection('patients').doc(ownerId).get();

    if (isTokenAdmin(req) || ownerId === req.user.uid) {
      if (!patientSnap.exists) {
        return res.status(404).json({ error: 'Care profile not found.', code: 'PATIENT_NOT_FOUND' });
      }
      return res.json({
        patient: { id: patientSnap.id, ...patientSnap.data() },
        isOwner: ownerId === req.user.uid,
      });
    }

    const permCheck = await checkUserPermission(ownerId, req.user.uid);
    if (!permCheck.allowed) {
      return res.status(403).json({
        error: 'You do not have an active connection to view this profile.',
        code: 'PATIENT_ACCESS_DENIED',
      });
    }

    if (!patientSnap.exists) {
      return res.json({
        patient: filterProfileForConnectedUser(
          {
            patientId: ownerId,
            userId: ownerId,
            fullName: permCheck.access?.ownerName || 'Connected User',
            email: permCheck.access?.ownerEmail || '',
            status: 'active',
          },
          permCheck.access
        ),
        isOwner: false,
      });
    }

    return res.json({
      patient: filterProfileForConnectedUser(patientSnap.data(), permCheck.access),
      isOwner: false,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * PATCH /api/patients/:patientId
 * Allowed for the profile owner OR a connected user explicitly granted `editProfile: true`.
 */
router.patch('/:patientId', async (req, res, next) => {
  try {
    if (!ensureAdminSdk(res)) return;

    const ownerId = sanitizeText(req.params.patientId, 128);
    const patientRef = adminDb.collection('patients').doc(ownerId);
    const patientSnap = await patientRef.get();
    if (!patientSnap.exists) {
      return res.status(404).json({ error: 'Care profile not found.', code: 'PATIENT_NOT_FOUND' });
    }

    const permCheck = isTokenAdmin(req)
      ? { allowed: true, isOwner: false }
      : await checkUserPermission(ownerId, req.user.uid, 'editProfile');

    if (!permCheck.allowed) {
      return res.status(403).json({
        error: 'You do not have permission to edit this care profile.',
        code: 'PATIENT_EDIT_DENIED',
      });
    }

    const safeUpdates = pickPatientSelfUpdates(req.body);
    if (Object.keys(safeUpdates).length === 0) {
      return res.status(400).json({
        error: 'No permitted profile fields were provided.',
        code: 'NO_VALID_UPDATES',
      });
    }

    safeUpdates.updatedAt = FieldValue.serverTimestamp();
    await patientRef.update(safeUpdates);
    const updated = await patientRef.get();
    return res.json({
      message: 'Care profile updated.',
      patient: { id: updated.id, ...updated.data() },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * PATCH /api/patients/:patientId/status
 * Owner or admin can toggle active/inactive status while preserving all history.
 */
router.patch('/:patientId/status', async (req, res, next) => {
  try {
    if (!ensureAdminSdk(res)) return;

    const status = sanitizeText(req.body?.status, 20);
    if (!PATIENT_STATUSES.includes(status)) {
      return res.status(400).json({ error: 'Status must be active or inactive.', code: 'INVALID_STATUS' });
    }

    const ownerId = sanitizeText(req.params.patientId, 128);
    if (!isTokenAdmin(req) && ownerId !== req.user.uid) {
      return res.status(403).json({
        error: 'Only the account owner can change profile status.',
        code: 'STATUS_CHANGE_DENIED',
      });
    }

    const patientRef = adminDb.collection('patients').doc(ownerId);
    const snap = await patientRef.get();
    if (!snap.exists) {
      return res.status(404).json({ error: 'Care profile not found.', code: 'PATIENT_NOT_FOUND' });
    }

    await patientRef.update({
      status,
      statusUpdatedAt: FieldValue.serverTimestamp(),
      statusUpdatedBy: req.user.uid,
      updatedAt: FieldValue.serverTimestamp(),
    });

    const updated = await patientRef.get();
    res.json({
      message: `Profile marked as ${status}. Historical records have been preserved.`,
      patient: { id: updated.id, ...updated.data() },
    });
  } catch (error) {
    next(error);
  }
});

export default router;
