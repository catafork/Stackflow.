import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { requireVerifiedEmail, verifyFirebaseToken } from '../middleware/authMiddleware.js';
import {
  deleteFirestoreDoc,
  getFirestoreDoc,
  patchFirestoreDoc,
  queryFirestoreDocs,
  setFirestoreDoc,
  tsFromMs,
} from '../services/firestoreRestStore.js';
import {
  buildQrImportUrl,
  buildSanitizedImportResponse,
  decryptShareSecretForOwner,
  encryptShareSecretForOwner,
  generatePharmacistListId,
  generateQrToken,
  generateSixDigitCode,
  hashShareCredential,
  isValidQrToken,
  isValidSixDigitCode,
  sanitizeExpiryHours,
  validatePharmacistListPayload,
} from '../utils/pharmacistListValidation.js';
import { sanitizeText } from '../utils/validation.js';

const router = Router();

const listManageLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many pharmacist list requests. Please wait a few minutes and try again.',
    code: 'PHARMACIST_LIST_RATE_LIMITED',
  },
});

const shareGenerateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many share code generation requests. Please wait before regenerating again.',
    code: 'SHARE_GENERATE_RATE_LIMITED',
  },
});

// Strict brute-force protection for 6-digit code & QR token lookup
const importResolveIpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 12,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error:
      'Too many medicine code lookup attempts. Please wait 15 minutes before trying again.',
    code: 'IMPORT_CODE_RATE_LIMITED',
  },
});

// Per-user sliding-window brute-force guard (defense-in-depth alongside IP rate limiter)
const userResolveAttempts = new Map();
const USER_WINDOW_MS = 15 * 60 * 1000;
const USER_MAX_ATTEMPTS = 12;

function checkPerUserResolveLimit(uid) {
  const now = Date.now();
  const prev = (userResolveAttempts.get(uid) || []).filter((ts) => now - ts < USER_WINDOW_MS);
  if (prev.length >= USER_MAX_ATTEMPTS) {
    userResolveAttempts.set(uid, prev);
    return false;
  }
  prev.push(now);
  userResolveAttempts.set(uid, prev);
  return true;
}

router.use(verifyFirebaseToken, requireVerifiedEmail);

function toMillis(val) {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  const parsed = Date.parse(val);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function computeEffectiveShareStatus(listDoc, nowMs = Date.now()) {
  if (!listDoc?.activeCodeId) return 'unshared';
  if (listDoc.shareStatus === 'revoked') return 'revoked';
  const expMs = toMillis(listDoc.activeExpiresAt);
  if (expMs && nowMs >= expMs) return 'expired';
  return listDoc.shareStatus || 'active';
}

function formatOwnerListSummary(listDoc) {
  const effectiveShareStatus = computeEffectiveShareStatus(listDoc);
  return {
    listId: listDoc.listId || listDoc._docId,
    title: listDoc.title || 'Pharmacist Medicine List',
    notes: listDoc.notes || '',
    pharmacyName: listDoc.pharmacyName || '',
    medicines: Array.isArray(listDoc.medicines) ? listDoc.medicines : [],
    medicineCount: Array.isArray(listDoc.medicines) ? listDoc.medicines.length : 0,
    status: listDoc.status || 'active',
    shareStatus: effectiveShareStatus,
    hasActiveShare: effectiveShareStatus === 'active',
    activeExpiresAt: listDoc.activeExpiresAt || null,
    createdAt: listDoc.createdAt || null,
    updatedAt: listDoc.updatedAt || null,
  };
}

function getClientOriginFromReq(req) {
  const origin = req.headers.origin;
  if (typeof origin === 'string' && /^https?:\/\/[^/\s]+$/i.test(origin)) {
    return origin;
  }
  return String(process.env.CLIENT_URL || 'http://localhost:5174').split(',')[0].trim();
}

/**
 * Checks that the authenticated user's editable profile tag is currently `pharmacist`.
 * Note: This ONLY scopes pharmacist list creation — it NEVER grants access to any other user's data.
 */
async function ensurePharmacistProfileTag(uid, idToken) {
  const userDoc = await getFirestoreDoc('users', uid, { idToken });
  const tag = String(userDoc?.profileTag || userDoc?.role || '').toLowerCase();
  if (tag !== 'pharmacist') {
    const err = new Error(
      'Switch your profile tag to Pharmacist in Profile / Settings to create pharmacist medicine lists.'
    );
    err.statusCode = 403;
    err.code = 'PHARMACIST_TAG_REQUIRED';
    throw err;
  }
  return userDoc;
}

async function revokeExistingShareForList(listDoc, uid, idToken, nowMs = Date.now()) {
  const revokedAt = tsFromMs(nowMs);
  if (listDoc?.activeCodeId) {
    try {
      await patchFirestoreDoc(
        'medicineShareCodes',
        listDoc.activeCodeId,
        {
          status: 'revoked',
          revokedAt,
          updatedAt: revokedAt,
        },
        { idToken }
      );
    } catch {
      // Ignore if already deleted/missing
    }
  }
  if (listDoc?.activeTokenHash) {
    try {
      await patchFirestoreDoc(
        'medicineShareTokens',
        listDoc.activeTokenHash,
        {
          status: 'revoked',
          revokedAt,
          updatedAt: revokedAt,
        },
        { idToken }
      );
    } catch {
      // Ignore if already deleted/missing
    }
  }
}

async function mintNewShareForList({ listDoc, uid, idToken, expiryHours, clientOrigin }) {
  const nowMs = Date.now();
  const safeHours = sanitizeExpiryHours(expiryHours);
  const expiresAtMs = nowMs + safeHours * 60 * 60 * 1000;

  // Revoke any previous active share credentials for this list first
  await revokeExistingShareForList(listDoc, uid, idToken, nowMs);

  // Generate a unique 6-digit code among active codes
  let code = '';
  let codeHash = '';
  for (let attempt = 0; attempt < 15; attempt += 1) {
    const candidate = generateSixDigitCode();
    const candidateHash = hashShareCredential('code', candidate, process.env);
    let existing = null;
    try {
      existing = await getFirestoreDoc('medicineShareCodes', candidateHash, { idToken });
    } catch (err) {
      // If a non-owned active code somehow collided, 403 means doc exists -> retry!
      if (err?.isPermissionDenied) {
        continue;
      }
      throw err;
    }
    const existingActive =
      existing &&
      existing.status === 'active' &&
      toMillis(existing.expiresAt) > nowMs;
    if (!existingActive) {
      code = candidate;
      codeHash = candidateHash;
      break;
    }
  }

  if (!code || !codeHash) {
    const err = new Error('Could not generate a unique sharing code. Please try again.');
    err.statusCode = 503;
    err.code = 'CODE_COLLISION_RETRY';
    throw err;
  }

  const qrToken = generateQrToken();
  const qrTokenHash = hashShareCredential('token', qrToken, process.env);
  const encryptedShare = encryptShareSecretForOwner({ code, qrToken }, process.env);
  const createdTs = tsFromMs(nowMs);
  const expiresTs = tsFromMs(expiresAtMs);

  const shareCodeDoc = {
    codeId: codeHash,
    listId: listDoc.listId,
    createdBy: uid,
    codeHash,
    qrTokenHash,
    encryptedShare,
    listTitle: listDoc.title || 'Pharmacist Medicine List',
    listNotes: listDoc.notes || '',
    pharmacyName: listDoc.pharmacyName || '',
    pharmacistDisplayName: listDoc.pharmacistDisplayName || 'Pharmacist',
    medicinesSnapshot: Array.isArray(listDoc.medicines) ? listDoc.medicines : [],
    status: 'active',
    expiresAt: expiresTs,
    createdAt: createdTs,
    updatedAt: createdTs,
    revokedAt: null,
  };

  const shareTokenDoc = {
    tokenId: qrTokenHash,
    codeId: codeHash,
    listId: listDoc.listId,
    createdBy: uid,
    status: 'active',
    expiresAt: expiresTs,
    createdAt: createdTs,
    updatedAt: createdTs,
    revokedAt: null,
  };

  await setFirestoreDoc('medicineShareCodes', codeHash, shareCodeDoc, { idToken });
  await setFirestoreDoc('medicineShareTokens', qrTokenHash, shareTokenDoc, { idToken });

  await patchFirestoreDoc(
    'pharmacistMedicineLists',
    listDoc.listId,
    {
      activeCodeId: codeHash,
      activeTokenHash: qrTokenHash,
      activeExpiresAt: expiresTs,
      shareStatus: 'active',
      updatedAt: createdTs,
    },
    { idToken }
  );

  return {
    code,
    qrToken,
    qrUrl: buildQrImportUrl(qrToken, clientOrigin),
    status: 'active',
    expiresAt: new Date(expiresAtMs).toISOString(),
    expiresInHours: safeHours,
    createdAt: new Date(nowMs).toISOString(),
  };
}

// ============================================================================
// Pharmacist List Management Endpoints (Strictly Owner-Scoped)
// ============================================================================

/**
 * GET /api/pharmacist-lists
 * Lists only medicine lists created by the authenticated user.
 */
router.get('/', listManageLimiter, async (req, res, next) => {
  try {
    const uid = req.user.uid;
    const docs = await queryFirestoreDocs(
      'pharmacistMedicineLists',
      [['createdBy', uid]],
      { idToken: req.idToken, limit: 100 }
    );

    const activeDocs = docs
      .filter((d) => d.status !== 'deleted')
      .map(formatOwnerListSummary)
      .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));

    const activeSharedLists = activeDocs.filter((l) => l.shareStatus === 'active').length;
    const totalMedicines = activeDocs.reduce((sum, l) => sum + l.medicineCount, 0);

    res.json({
      lists: activeDocs,
      summary: {
        totalLists: activeDocs.length,
        activeSharedLists,
        totalMedicines,
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/pharmacist-lists
 * Creates a new pharmacist medicine list and optionally generates its initial QR + 6-digit code.
 */
router.post('/', listManageLimiter, async (req, res, next) => {
  try {
    const uid = req.user.uid;
    const userDoc = await ensurePharmacistProfileTag(uid, req.idToken);

    const check = validatePharmacistListPayload(req.body || {});
    if (!check.valid) {
      return res.status(400).json({ error: check.error, code: 'INVALID_MEDICINE_LIST' });
    }

    const nowMs = Date.now();
    const listId = generatePharmacistListId();
    const nowTs = tsFromMs(nowMs);
    const pharmacyName =
      check.value.pharmacyName ||
      String(userDoc?.pharmacistDetails?.pharmacyName || '').trim().slice(0, 140);
    const pharmacistDisplayName = String(
      userDoc?.fullName || req.user.email?.split('@')[0] || 'Pharmacist'
    ).slice(0, 120);

    const listDoc = {
      listId,
      createdBy: uid,
      title: check.value.title,
      notes: check.value.notes,
      pharmacyName,
      pharmacistDisplayName,
      medicines: check.value.medicines,
      status: 'active',
      shareStatus: 'unshared',
      activeCodeId: null,
      activeTokenHash: null,
      activeExpiresAt: null,
      createdAt: nowTs,
      updatedAt: nowTs,
    };

    await setFirestoreDoc('pharmacistMedicineLists', listId, listDoc, { idToken: req.idToken });

    let share = null;
    if (req.body?.generateShare !== false) {
      share = await mintNewShareForList({
        listDoc,
        uid,
        idToken: req.idToken,
        expiryHours: req.body?.expiryHours,
        clientOrigin: getClientOriginFromReq(req),
      });
      listDoc.shareStatus = 'active';
      listDoc.activeCodeId = 'generated';
      listDoc.activeExpiresAt = share.expiresAt;
    }

    res.status(201).json({
      list: formatOwnerListSummary({
        ...listDoc,
        createdAt: new Date(nowMs).toISOString(),
        updatedAt: new Date(nowMs).toISOString(),
      }),
      share,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * PATCH /api/pharmacist-lists/:listId
 * Updates a pharmacist's own medicine list and syncs any active share snapshot.
 */
router.patch('/:listId', listManageLimiter, async (req, res, next) => {
  try {
    const uid = req.user.uid;
    const listId = sanitizeText(req.params.listId, 80);
    if (!listId) {
      return res.status(400).json({ error: 'Invalid list ID.', code: 'INVALID_LIST_ID' });
    }

    const existing = await getFirestoreDoc('pharmacistMedicineLists', listId, {
      idToken: req.idToken,
    });
    if (!existing || existing.status === 'deleted') {
      return res.status(404).json({ error: 'Medicine list not found.', code: 'LIST_NOT_FOUND' });
    }
    if (existing.createdBy !== uid) {
      return res.status(403).json({
        error: 'You can only edit medicine lists that you created.',
        code: 'LIST_FORBIDDEN',
      });
    }

    const check = validatePharmacistListPayload(req.body || {});
    if (!check.valid) {
      return res.status(400).json({ error: check.error, code: 'INVALID_MEDICINE_LIST' });
    }

    const nowMs = Date.now();
    const nowTs = tsFromMs(nowMs);
    const updatedFields = {
      title: check.value.title,
      notes: check.value.notes,
      pharmacyName: check.value.pharmacyName || existing.pharmacyName || '',
      medicines: check.value.medicines,
      updatedAt: nowTs,
    };

    await patchFirestoreDoc('pharmacistMedicineLists', listId, updatedFields, {
      idToken: req.idToken,
    });

    // Keep active share code snapshot synchronized so QR/code imports see latest edits
    if (existing.activeCodeId && computeEffectiveShareStatus(existing, nowMs) === 'active') {
      try {
        await patchFirestoreDoc(
          'medicineShareCodes',
          existing.activeCodeId,
          {
            listTitle: updatedFields.title,
            listNotes: updatedFields.notes,
            pharmacyName: updatedFields.pharmacyName,
            medicinesSnapshot: updatedFields.medicines,
            updatedAt: nowTs,
          },
          { idToken: req.idToken }
        );
      } catch {
        // Non-fatal if share code was already expired
      }
    }

    res.json({
      list: formatOwnerListSummary({
        ...existing,
        ...updatedFields,
        updatedAt: new Date(nowMs).toISOString(),
      }),
    });
  } catch (error) {
    next(error);
  }
});

/**
 * DELETE /api/pharmacist-lists/:listId
 * Deletes a pharmacist's own list and immediately revokes any active QR/6-digit code.
 */
router.delete('/:listId', listManageLimiter, async (req, res, next) => {
  try {
    const uid = req.user.uid;
    const listId = sanitizeText(req.params.listId, 80);
    if (!listId) {
      return res.status(400).json({ error: 'Invalid list ID.', code: 'INVALID_LIST_ID' });
    }

    const existing = await getFirestoreDoc('pharmacistMedicineLists', listId, {
      idToken: req.idToken,
    });
    if (!existing) {
      return res.status(404).json({ error: 'Medicine list not found.', code: 'LIST_NOT_FOUND' });
    }
    if (existing.createdBy !== uid) {
      return res.status(403).json({
        error: 'You can only delete medicine lists that you created.',
        code: 'LIST_FORBIDDEN',
      });
    }

    await revokeExistingShareForList(existing, uid, req.idToken, Date.now());
    await deleteFirestoreDoc('pharmacistMedicineLists', listId, { idToken: req.idToken });

    res.json({ deleted: true, listId });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/pharmacist-lists/:listId/share
 * Returns the owner's active QR & 6-digit sharing credentials (decrypted server-side strictly for createdBy).
 */
router.get('/:listId/share', listManageLimiter, async (req, res, next) => {
  try {
    const uid = req.user.uid;
    const listId = sanitizeText(req.params.listId, 80);
    const listDoc = await getFirestoreDoc('pharmacistMedicineLists', listId, {
      idToken: req.idToken,
    });

    if (!listDoc || listDoc.status === 'deleted') {
      return res.status(404).json({ error: 'Medicine list not found.', code: 'LIST_NOT_FOUND' });
    }
    if (listDoc.createdBy !== uid) {
      return res.status(403).json({
        error: 'Only the creator of this medicine list can view its sharing credentials.',
        code: 'LIST_FORBIDDEN',
      });
    }

    if (!listDoc.activeCodeId) {
      return res.json({ share: null, shareStatus: 'unshared' });
    }

    const codeDoc = await getFirestoreDoc('medicineShareCodes', listDoc.activeCodeId, {
      idToken: req.idToken,
    });
    if (!codeDoc) {
      return res.json({ share: null, shareStatus: 'unshared' });
    }

    const nowMs = Date.now();
    const expMs = toMillis(codeDoc.expiresAt);
    const effectiveStatus =
      codeDoc.status === 'revoked'
        ? 'revoked'
        : expMs && nowMs >= expMs
          ? 'expired'
          : codeDoc.status || 'active';

    if (effectiveStatus !== 'active') {
      return res.json({
        share: {
          status: effectiveStatus,
          expiresAt: codeDoc.expiresAt || null,
          revokedAt: codeDoc.revokedAt || null,
          createdAt: codeDoc.createdAt || null,
        },
        shareStatus: effectiveStatus,
      });
    }

    const decrypted = decryptShareSecretForOwner(codeDoc.encryptedShare, process.env);
    if (!decrypted?.code || !decrypted?.qrToken) {
      return res.json({
        share: null,
        shareStatus: 'regenerate_required',
      });
    }

    res.json({
      shareStatus: 'active',
      share: {
        code: decrypted.code,
        qrToken: decrypted.qrToken,
        qrUrl: buildQrImportUrl(decrypted.qrToken, getClientOriginFromReq(req)),
        status: 'active',
        expiresAt: codeDoc.expiresAt || null,
        createdAt: codeDoc.createdAt || null,
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/pharmacist-lists/:listId/share
 * Generates (or regenerates) a unique 6-digit access code and opaque QR token.
 */
router.post('/:listId/share', shareGenerateLimiter, async (req, res, next) => {
  try {
    const uid = req.user.uid;
    const listId = sanitizeText(req.params.listId, 80);
    const listDoc = await getFirestoreDoc('pharmacistMedicineLists', listId, {
      idToken: req.idToken,
    });

    if (!listDoc || listDoc.status === 'deleted') {
      return res.status(404).json({ error: 'Medicine list not found.', code: 'LIST_NOT_FOUND' });
    }
    if (listDoc.createdBy !== uid) {
      return res.status(403).json({
        error: 'Only the creator of this medicine list can generate sharing codes.',
        code: 'LIST_FORBIDDEN',
      });
    }

    const share = await mintNewShareForList({
      listDoc,
      uid,
      idToken: req.idToken,
      expiryHours: req.body?.expiryHours,
      clientOrigin: getClientOriginFromReq(req),
    });

    res.status(201).json({ share });
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/pharmacist-lists/:listId/revoke
 * Immediately revokes the active QR code and 6-digit access code.
 */
router.post('/:listId/revoke', listManageLimiter, async (req, res, next) => {
  try {
    const uid = req.user.uid;
    const listId = sanitizeText(req.params.listId, 80);
    const listDoc = await getFirestoreDoc('pharmacistMedicineLists', listId, {
      idToken: req.idToken,
    });

    if (!listDoc || listDoc.status === 'deleted') {
      return res.status(404).json({ error: 'Medicine list not found.', code: 'LIST_NOT_FOUND' });
    }
    if (listDoc.createdBy !== uid) {
      return res.status(403).json({
        error: 'Only the creator of this medicine list can revoke sharing access.',
        code: 'LIST_FORBIDDEN',
      });
    }

    const nowMs = Date.now();
    await revokeExistingShareForList(listDoc, uid, req.idToken, nowMs);
    await patchFirestoreDoc(
      'pharmacistMedicineLists',
      listId,
      {
        shareStatus: 'revoked',
        updatedAt: tsFromMs(nowMs),
      },
      { idToken: req.idToken }
    );

    res.json({ revoked: true, listId, shareStatus: 'revoked' });
  } catch (error) {
    next(error);
  }
});

// ============================================================================
// Recipient Medicine Import Resolution Endpoint (Web & APK — Rate-Limited)
// ============================================================================

/**
 * POST /api/pharmacist-lists/import/resolve
 * Validates a 6-digit numeric access code OR an opaque QR token on the backend,
 * checks expiration and revocation, enforces brute-force rate limits, and returns
 * ONLY the sanitized medicine list fields required for user review & import.
 */
router.post('/import/resolve', importResolveIpLimiter, async (req, res, next) => {
  try {
    const uid = req.user.uid;
    if (!checkPerUserResolveLimit(uid)) {
      return res.status(429).json({
        error:
          'Too many code lookup attempts on your account. Please wait 15 minutes and try again.',
        code: 'IMPORT_CODE_RATE_LIMITED',
      });
    }

    const rawCode = String(req.body?.code || '').trim();
    const rawToken = String(req.body?.token || '').trim();

    if (!rawCode && !rawToken) {
      return res.status(400).json({
        error: 'Enter a 6-digit access code or scan a valid Medi Reminder QR code.',
        code: 'IMPORT_CREDENTIAL_REQUIRED',
      });
    }

    let codeHash = '';

    if (rawToken) {
      if (!isValidQrToken(rawToken)) {
        return res.status(400).json({
          error: 'This QR code is not a valid Medi Reminder medicine list QR.',
          code: 'INVALID_QR_TOKEN',
        });
      }
      const tokenHash = hashShareCredential('token', rawToken, process.env);
      let tokenDoc = null;
      try {
        tokenDoc = await getFirestoreDoc('medicineShareTokens', tokenHash, {
          idToken: req.idToken,
        });
      } catch (err) {
        if (err?.isPermissionDenied) {
          return res.status(410).json({
            error:
              'This QR code is expired, revoked, or no longer available. Ask your pharmacist for a fresh QR or 6-digit code.',
            code: 'SHARE_CODE_UNAVAILABLE',
          });
        }
        throw err;
      }

      if (!tokenDoc) {
        return res.status(404).json({
          error: 'No active medicine list matches this QR code.',
          code: 'SHARE_CODE_INVALID',
        });
      }
      if (tokenDoc.status === 'revoked') {
        return res.status(410).json({
          error: 'This medicine list QR code has been revoked by the pharmacist.',
          code: 'SHARE_CODE_REVOKED',
        });
      }
      if (toMillis(tokenDoc.expiresAt) && Date.now() >= toMillis(tokenDoc.expiresAt)) {
        return res.status(410).json({
          error: 'This medicine list QR code has expired. Ask your pharmacist for a new code.',
          code: 'SHARE_CODE_EXPIRED',
        });
      }
      codeHash = tokenDoc.codeId || '';
    } else {
      if (!isValidSixDigitCode(rawCode)) {
        return res.status(400).json({
          error: 'Access code must be exactly 6 numeric digits (e.g., 482910).',
          code: 'INVALID_CODE_FORMAT',
        });
      }
      codeHash = hashShareCredential('code', rawCode, process.env);
    }

    if (!codeHash) {
      return res.status(404).json({
        error: 'Invalid or unavailable medicine sharing code.',
        code: 'SHARE_CODE_INVALID',
      });
    }

    let shareDoc = null;
    try {
      shareDoc = await getFirestoreDoc('medicineShareCodes', codeHash, {
        idToken: req.idToken,
      });
    } catch (err) {
      if (err?.isPermissionDenied) {
        return res.status(410).json({
          error:
            'This medicine sharing code is invalid, expired, or has been revoked by the pharmacist.',
          code: 'SHARE_CODE_UNAVAILABLE',
        });
      }
      throw err;
    }

    if (!shareDoc) {
      return res.status(404).json({
        error: 'Invalid or unavailable 6-digit code. Check the digits and try again.',
        code: 'SHARE_CODE_INVALID',
      });
    }

    if (shareDoc.status === 'revoked') {
      return res.status(410).json({
        error: 'This sharing code has been revoked by the pharmacist.',
        code: 'SHARE_CODE_REVOKED',
      });
    }

    if (toMillis(shareDoc.expiresAt) && Date.now() >= toMillis(shareDoc.expiresAt)) {
      return res.status(410).json({
        error: 'This sharing code has expired. Ask your pharmacist for a new code or QR.',
        code: 'SHARE_CODE_EXPIRED',
      });
    }

    if (shareDoc.status !== 'active') {
      return res.status(410).json({
        error: 'This medicine list is no longer available for import.',
        code: 'SHARE_CODE_UNAVAILABLE',
      });
    }

    return res.json({
      importList: buildSanitizedImportResponse(shareDoc),
    });
  } catch (error) {
    next(error);
  }
});

export default router;
