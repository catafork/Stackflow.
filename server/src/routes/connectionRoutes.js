import crypto from 'node:crypto';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { adminDb, hasAdminCredentials } from '../config/firebaseAdmin.js';
import { requireVerifiedEmail, verifyFirebaseToken } from '../middleware/authMiddleware.js';
import { EMPTY_PERMISSIONS, sanitizePermissions, sanitizeText } from '../utils/validation.js';

const router = Router();

const inviteLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many invitation code attempts. Please wait a few minutes and try again.',
    code: 'INVITE_RATE_LIMITED',
  },
});

router.use(verifyFirebaseToken, requireVerifiedEmail);

function makeEventId() {
  return `CEV-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

function makeSecureInviteCode(length = 10) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

/**
 * POST /api/connections/invites
 * Generates a secure invitation code with configurable expiration & usage limit.
 */
router.post('/invites', inviteLimiter, async (req, res, next) => {
  try {
    if (!hasAdminCredentials || !adminDb) {
      return res.status(503).json({
        error: 'Server Admin SDK credentials are not configured.',
        code: 'ADMIN_SDK_UNCONFIGURED',
      });
    }

    const uid = req.user.uid;
    const expiresInHours = Math.min(Math.max(Number(req.body?.expiresInHours) || 48, 1), 720);
    const rawMax = req.body?.maxUses !== undefined ? Number(req.body.maxUses) : 1;
    const maxUses = Number.isFinite(rawMax) && rawMax >= 0 ? Math.min(Math.round(rawMax), 25) : 1;

    const ownerSnap = await adminDb.collection('users').doc(uid).get();
    const owner = ownerSnap.exists ? ownerSnap.data() : {};
    const code = makeSecureInviteCode(10);
    const expiresAt = Timestamp.fromDate(new Date(Date.now() + expiresInHours * 60 * 60 * 1000));

    await adminDb.collection('careInvites').doc(code).set({
      inviteCode: code,
      ownerId: uid,
      patientId: uid,
      ownerName: owner.fullName || req.user.email || 'Medi Reminder User',
      patientName: owner.fullName || req.user.email || 'Medi Reminder User',
      ownerEmail: owner.email || req.user.email || '',
      ownerPhoto: owner.profileImage || '',
      ownerTag: owner.profileTag || owner.role || 'patient',
      active: true,
      maxUses,
      usesCount: 0,
      expiresInHours,
      createdAt: FieldValue.serverTimestamp(),
      expiresAt,
    });

    res.status(201).json({
      inviteCode: code,
      expiresAt: expiresAt.toDate().toISOString(),
      expiresInHours,
      maxUses,
      usesCount: 0,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/connections/redeem
 * Rate-limited invitation redemption enforcing expiration, usage limit, duplicate prevention,
 * least-privilege pending initialization, and immutable connectionEvents logging.
 */
router.post('/redeem', inviteLimiter, async (req, res, next) => {
  try {
    if (!hasAdminCredentials || !adminDb) {
      return res.status(503).json({
        error: 'Server Admin SDK credentials are not configured.',
        code: 'ADMIN_SDK_UNCONFIGURED',
      });
    }

    const inviteCode = sanitizeText(req.body?.inviteCode, 32).toUpperCase().replace(/\s+/g, '');
    const relationship = sanitizeText(req.body?.relationship, 60) || 'Care Connection';
    if (!inviteCode) {
      return res.status(400).json({ error: 'Invite code is required.', code: 'INVITE_CODE_REQUIRED' });
    }

    const requesterId = req.user.uid;
    const inviteRef = adminDb.collection('careInvites').doc(inviteCode);
    const requesterSnap = await adminDb.collection('users').doc(requesterId).get();
    const requesterData = requesterSnap.exists ? requesterSnap.data() : {};

    const result = await adminDb.runTransaction(async (tx) => {
      const inviteSnap = await tx.get(inviteRef);
      if (!inviteSnap.exists) {
        const err = new Error('Invite code was not found.');
        err.status = 404;
        err.code = 'INVITE_NOT_FOUND';
        throw err;
      }

      const invite = inviteSnap.data();
      if (!invite.active) {
        const err = new Error('This invite code is no longer active.');
        err.status = 400;
        err.code = 'INVITE_INACTIVE';
        throw err;
      }
      if (invite.expiresAt && invite.expiresAt.toDate() < new Date()) {
        const err = new Error('This invite code has expired.');
        err.status = 400;
        err.code = 'INVITE_EXPIRED';
        throw err;
      }

      const maxUses = Number(invite.maxUses || 0);
      const usesCount = Number(invite.usesCount || 0);
      if (maxUses > 0 && usesCount >= maxUses) {
        const err = new Error('This invite code has reached its maximum usage limit.');
        err.status = 400;
        err.code = 'INVITE_USAGE_EXCEEDED';
        throw err;
      }

      const ownerId = invite.ownerId || invite.patientId;
      if (ownerId === requesterId) {
        const err = new Error('You cannot connect your account to itself.');
        err.status = 400;
        err.code = 'SELF_CONNECT';
        throw err;
      }

      const accessId = `${ownerId}_${requesterId}`;
      const accessRef = adminDb.collection('patientAccess').doc(accessId);
      const existingAccess = await tx.get(accessRef);
      if (existingAccess.exists) {
        const status = existingAccess.data().accessStatus;
        if (status === 'active') {
          const err = new Error('You already have an active connection with this user.');
          err.status = 409;
          err.code = 'DUPLICATE_CONNECTION';
          throw err;
        }
        if (status === 'pending') {
          const err = new Error('A pending connection request already exists for this user.');
          err.status = 409;
          err.code = 'PENDING_CONNECTION_EXISTS';
          throw err;
        }
      }

      const ownerSnap = await tx.get(adminDb.collection('users').doc(ownerId));
      const ownerData = ownerSnap.exists ? ownerSnap.data() : {};

      const nextUses = usesCount + 1;
      tx.update(inviteRef, {
        usesCount: nextUses,
        active: maxUses > 0 && nextUses >= maxUses ? false : true,
        updatedAt: FieldValue.serverTimestamp(),
      });

      tx.set(accessRef, {
        accessId,
        ownerId,
        patientId: ownerId,
        patientUserId: ownerId,
        ownerName: ownerData.fullName || invite.ownerName || invite.patientName || 'User',
        ownerEmail: ownerData.email || invite.ownerEmail || '',
        ownerPhoto: ownerData.profileImage || invite.ownerPhoto || '',
        ownerTag: ownerData.profileTag || ownerData.role || 'patient',
        granteeId: requesterId,
        familyMemberId: requesterId,
        granteeName: requesterData.fullName || req.user.email || 'User',
        granteeEmail: requesterData.email || req.user.email || '',
        granteePhoto: requesterData.profileImage || '',
        granteeTag: requesterData.profileTag || requesterData.role || 'family_member',
        relationship,
        inviteCode,
        accessStatus: 'pending',
        permissions: { ...EMPTY_PERMISSIONS },
        requestedAt: FieldValue.serverTimestamp(),
        grantedAt: null,
        grantedBy: null,
        revokedAt: null,
        updatedAt: FieldValue.serverTimestamp(),
      });

      const eventId = makeEventId();
      tx.set(adminDb.collection('connectionEvents').doc(eventId), {
        eventId,
        accessId,
        ownerId,
        granteeId: requesterId,
        actorId: requesterId,
        eventType: 'request_sent',
        metadata: { relationship, inviteCode },
        timestamp: FieldValue.serverTimestamp(),
      });

      return {
        accessId,
        ownerName: ownerData.fullName || invite.ownerName || 'the user',
      };
    });

    res.status(201).json({
      message: `Connection request sent to ${result.ownerName}. Waiting for their approval and permission settings.`,
      accessId: result.accessId,
      accessStatus: 'pending',
    });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ error: error.message, code: error.code || 'REDEEM_FAILED' });
    }
    next(error);
  }
});

/**
 * PATCH /api/connections/:accessId/permissions
 * Only the data owner can approve, reject, revoke, or modify permissions.
 * Connected user may only cancel their pending request or leave/revoke their active connection.
 */
router.patch('/:accessId/permissions', async (req, res, next) => {
  try {
    if (!hasAdminCredentials || !adminDb) {
      return res.status(503).json({
        error: 'Server Admin SDK credentials are not configured.',
        code: 'ADMIN_SDK_UNCONFIGURED',
      });
    }

    const accessRef = adminDb.collection('patientAccess').doc(req.params.accessId);
    const snap = await accessRef.get();
    if (!snap.exists) {
      return res.status(404).json({ error: 'Connection record not found.', code: 'ACCESS_NOT_FOUND' });
    }

    const existing = snap.data();
    const ownerId = existing.ownerId || existing.patientId;
    const granteeId = existing.granteeId || existing.familyMemberId;

    const status = sanitizeText(req.body?.accessStatus || existing.accessStatus, 20);
    if (!['active', 'pending', 'declined', 'revoked', 'cancelled', 'expired'].includes(status)) {
      return res.status(400).json({ error: 'Invalid access status.', code: 'INVALID_STATUS' });
    }

    const batch = adminDb.batch();
    const eventId = makeEventId();

    if (req.user.uid === granteeId && req.user.uid !== ownerId) {
      if (!['revoked', 'cancelled'].includes(status)) {
        return res.status(403).json({
          error: 'Only the account owner can approve or change granted permissions.',
          code: 'OWNER_ONLY',
        });
      }
      batch.update(accessRef, {
        accessStatus: status,
        revokedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      batch.set(adminDb.collection('connectionEvents').doc(eventId), {
        eventId,
        accessId: req.params.accessId,
        ownerId,
        granteeId,
        actorId: req.user.uid,
        eventType: status === 'cancelled' ? 'cancelled' : 'removed',
        metadata: {},
        timestamp: FieldValue.serverTimestamp(),
      });
      await batch.commit();
      return res.json({ message: 'Connection updated.', accessStatus: status });
    }

    if (req.user.uid !== ownerId) {
      return res.status(403).json({
        error: 'You are not authorized to manage this connection.',
        code: 'ACCESS_FORBIDDEN',
      });
    }

    const permissions =
      req.body?.permissions !== undefined
        ? sanitizePermissions(req.body.permissions)
        : sanitizePermissions(existing.permissions);

    const isEnded = ['revoked', 'declined', 'cancelled', 'expired'].includes(status);
    batch.update(accessRef, {
      accessStatus: status,
      permissions: isEnded ? { ...EMPTY_PERMISSIONS } : permissions,
      grantedBy: status === 'active' ? req.user.uid : existing.grantedBy || null,
      grantedAt: status === 'active' ? FieldValue.serverTimestamp() : existing.grantedAt || null,
      revokedAt: isEnded ? FieldValue.serverTimestamp() : null,
      updatedAt: FieldValue.serverTimestamp(),
    });

    const eventType =
      status === 'active' && existing.accessStatus !== 'active'
        ? 'accepted'
        : status === 'declined'
          ? 'rejected'
          : status === 'revoked'
            ? 'revoked'
            : 'permissions_updated';

    batch.set(adminDb.collection('connectionEvents').doc(eventId), {
      eventId,
      accessId: req.params.accessId,
      ownerId,
      granteeId,
      actorId: req.user.uid,
      eventType,
      metadata: { accessStatus: status },
      timestamp: FieldValue.serverTimestamp(),
    });

    await batch.commit();
    const updated = await accessRef.get();
    res.json({
      message: 'Connection permissions updated.',
      access: { id: updated.id, ...updated.data() },
    });
  } catch (error) {
    next(error);
  }
});

export default router;
