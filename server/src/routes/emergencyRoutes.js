import { Router } from 'express';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb, hasAdminCredentials } from '../config/firebaseAdmin.js';
import { verifyFirebaseToken } from '../middleware/authMiddleware.js';
import {
  generateEmergencyContactId,
  validateEmergencyContactPayload,
} from '../utils/emergencyValidation.js';

const router = Router();
const CONTACTS_COL = 'emergencyContacts';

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

/**
 * Checks permission strictly via ownership or explicit `viewEmergencyContact` grant on patientAccess.
 * Profile tags (Patient / Family Member / Pharmacist) are NEVER used for authorization.
 */
async function canViewEmergencyContacts(ownerId, actorUid) {
  if (ownerId === actorUid) return true;
  const accessSnap = await adminDb
    .collection('patientAccess')
    .doc(`${ownerId}_${actorUid}`)
    .get();
  if (!accessSnap.exists) return false;
  const data = accessSnap.data();
  return data?.accessStatus === 'active' && Boolean(data?.permissions?.viewEmergencyContact);
}

router.get('/contacts', verifyFirebaseToken, async (req, res, next) => {
  try {
    if (!requireAdminDb(res)) return;
    const ownerId = String(req.query.ownerId || req.user.uid).trim();
    const allowed = await canViewEmergencyContacts(ownerId, req.user.uid);
    if (!allowed) {
      return res.status(403).json({
        error: 'You do not have explicit permission to view these emergency contacts.',
        code: 'EMERGENCY_ACCESS_DENIED',
      });
    }

    const snap = await adminDb.collection(CONTACTS_COL).where('ownerId', '==', ownerId).get();
    const contacts = snap.docs
      .map((d) => ({ contactId: d.id, ...d.data() }))
      .sort((a, b) => {
        const pa = a.priority === 'primary' ? 0 : 1;
        const pb = b.priority === 'primary' ? 0 : 1;
        if (pa !== pb) return pa - pb;
        return Number(a.priorityOrder ?? 999) - Number(b.priorityOrder ?? 999);
      });

    res.json({ contacts });
  } catch (error) {
    next(error);
  }
});

router.post('/contacts', verifyFirebaseToken, async (req, res, next) => {
  try {
    if (!requireAdminDb(res)) return;
    const { valid, errors, sanitized } = validateEmergencyContactPayload(req.body);
    if (!valid) {
      return res.status(400).json({
        error: 'Please correct the highlighted emergency contact fields.',
        code: 'VALIDATION_ERROR',
        errors,
      });
    }

    const ownerId = req.user.uid;
    const existingSnap = await adminDb
      .collection(CONTACTS_COL)
      .where('ownerId', '==', ownerId)
      .get();

    const contactId = generateEmergencyContactId();
    const priority =
      sanitized.priority === 'primary' || existingSnap.empty ? 'primary' : 'secondary';

    const batch = adminDb.batch();
    if (priority === 'primary') {
      existingSnap.forEach((docSnap) => {
        if (docSnap.data()?.priority === 'primary') {
          batch.update(docSnap.ref, {
            priority: 'secondary',
            priorityOrder: Math.max(1, Number(docSnap.data()?.priorityOrder) || 1),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      });
    }

    const docData = {
      contactId,
      ownerId,
      ...sanitized,
      priority,
      priorityOrder: priority === 'primary' ? 0 : existingSnap.size + 1,
      linkedConnectionId: String(req.body?.linkedConnectionId || '').trim().slice(0, 120),
      linkedUserId: String(req.body?.linkedUserId || '').trim().slice(0, 120),
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };

    batch.set(adminDb.collection(CONTACTS_COL).doc(contactId), docData);
    await batch.commit();

    res.status(201).json({ contact: docData });
  } catch (error) {
    next(error);
  }
});

router.patch('/contacts/:contactId', verifyFirebaseToken, async (req, res, next) => {
  try {
    if (!requireAdminDb(res)) return;
    const contactRef = adminDb.collection(CONTACTS_COL).doc(req.params.contactId);
    const snap = await contactRef.get();
    if (!snap.exists) {
      return res.status(404).json({ error: 'Emergency contact not found.', code: 'NOT_FOUND' });
    }
    if (snap.data()?.ownerId !== req.user.uid) {
      return res.status(403).json({
        error: 'Only the contact owner can edit this emergency contact.',
        code: 'FORBIDDEN',
      });
    }

    const { valid, errors, sanitized } = validateEmergencyContactPayload({
      ...snap.data(),
      ...req.body,
    });
    if (!valid) {
      return res.status(400).json({
        error: 'Please correct the highlighted fields.',
        code: 'VALIDATION_ERROR',
        errors,
      });
    }

    const batch = adminDb.batch();
    if (sanitized.priority === 'primary') {
      const existingSnap = await adminDb
        .collection(CONTACTS_COL)
        .where('ownerId', '==', req.user.uid)
        .get();
      existingSnap.forEach((docSnap) => {
        if (docSnap.id !== req.params.contactId && docSnap.data()?.priority === 'primary') {
          batch.update(docSnap.ref, {
            priority: 'secondary',
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      });
    }

    batch.update(contactRef, {
      ...sanitized,
      priorityOrder: sanitized.priority === 'primary' ? 0 : Number(snap.data()?.priorityOrder || 1),
      updatedAt: FieldValue.serverTimestamp(),
    });
    await batch.commit();

    const updated = await contactRef.get();
    res.json({ contact: updated.data() });
  } catch (error) {
    next(error);
  }
});

router.delete('/contacts/:contactId', verifyFirebaseToken, async (req, res, next) => {
  try {
    if (!requireAdminDb(res)) return;
    const contactRef = adminDb.collection(CONTACTS_COL).doc(req.params.contactId);
    const snap = await contactRef.get();
    if (!snap.exists) {
      return res.status(404).json({ error: 'Emergency contact not found.', code: 'NOT_FOUND' });
    }
    if (snap.data()?.ownerId !== req.user.uid) {
      return res.status(403).json({
        error: 'Only the contact owner can remove this emergency contact.',
        code: 'FORBIDDEN',
      });
    }

    await contactRef.delete();
    res.json({ message: 'Emergency contact removed.' });
  } catch (error) {
    next(error);
  }
});

export default router;
