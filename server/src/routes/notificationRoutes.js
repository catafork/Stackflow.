import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb, hasAdminCredentials } from '../config/firebaseAdmin.js';
import { requireVerifiedEmail, verifyFirebaseToken } from '../middleware/authMiddleware.js';
import {
  sanitizeNotificationPreferences,
  VALID_NOTIFICATION_CATEGORIES,
} from '../utils/notificationTypes.js';
import { sanitizeText } from '../utils/validation.js';

const router = Router();

const notifLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many notification requests. Please slow down and try again.',
    code: 'NOTIFICATION_RATE_LIMITED',
  },
});

router.use(verifyFirebaseToken, requireVerifiedEmail, notifLimiter);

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

/**
 * GET /api/notifications
 * Returns strictly the authenticated user's own notifications with optional category/limit filter.
 */
router.get('/', async (req, res, next) => {
  try {
    if (!ensureAdminSdk(res)) return;

    const uid = req.user.uid;
    const category = sanitizeText(req.query.category, 30);
    const limitNum = Math.min(Math.max(Number(req.query.limit) || 50, 1), 150);

    let q = adminDb.collection('notifications').where('userId', '==', uid);
    if (category && VALID_NOTIFICATION_CATEGORIES.has(category)) {
      q = q.where('category', '==', category);
    }

    const snap = await q.limit(limitNum).get();
    const notifications = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => {
        const aMs = a.createdAt?.toMillis?.() || 0;
        const bMs = b.createdAt?.toMillis?.() || 0;
        return bMs - aMs;
      });

    res.json({
      notifications,
      unreadCount: notifications.filter((n) => !n.read).length,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * PATCH /api/notifications/:notificationId/read
 */
router.patch('/:notificationId/read', async (req, res, next) => {
  try {
    if (!ensureAdminSdk(res)) return;

    const ref = adminDb.collection('notifications').doc(sanitizeText(req.params.notificationId, 160));
    const snap = await ref.get();
    if (!snap.exists) {
      return res.status(404).json({ error: 'Notification not found.', code: 'NOTIFICATION_NOT_FOUND' });
    }
    if (snap.data().userId !== req.user.uid) {
      return res.status(403).json({ error: 'Unauthorized notification access.', code: 'FORBIDDEN' });
    }

    await ref.update({
      read: true,
      readAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    res.json({ message: 'Notification marked as read.' });
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/notifications/read-all
 */
router.post('/read-all', async (req, res, next) => {
  try {
    if (!ensureAdminSdk(res)) return;

    const snap = await adminDb
      .collection('notifications')
      .where('userId', '==', req.user.uid)
      .where('read', '==', false)
      .limit(400)
      .get();

    const batch = adminDb.batch();
    snap.forEach((docSnap) => {
      batch.update(docSnap.ref, {
        read: true,
        readAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    if (!snap.empty) {
      await batch.commit();
    }
    res.json({ message: 'All notifications marked as read.', updated: snap.size });
  } catch (error) {
    next(error);
  }
});

/**
 * DELETE /api/notifications/:notificationId
 */
router.delete('/:notificationId', async (req, res, next) => {
  try {
    if (!ensureAdminSdk(res)) return;

    const ref = adminDb.collection('notifications').doc(sanitizeText(req.params.notificationId, 160));
    const snap = await ref.get();
    if (!snap.exists) {
      return res.status(404).json({ error: 'Notification not found.', code: 'NOTIFICATION_NOT_FOUND' });
    }
    if (snap.data().userId !== req.user.uid) {
      return res.status(403).json({ error: 'Unauthorized notification access.', code: 'FORBIDDEN' });
    }

    await ref.delete();
    res.json({ message: 'Notification deleted.' });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/notifications/preferences
 * Strictly returns the authenticated user's own notification preferences.
 */
router.get('/preferences', async (req, res, next) => {
  try {
    if (!ensureAdminSdk(res)) return;
    const snap = await adminDb.collection('notificationPreferences').doc(req.user.uid).get();
    const preferences = sanitizeNotificationPreferences(snap.exists ? snap.data() : {});
    res.json({ preferences: { userId: req.user.uid, ...preferences } });
  } catch (error) {
    next(error);
  }
});

/**
 * PUT /api/notifications/preferences
 * Strictly updates only the authenticated user's own notification preferences.
 */
router.put('/preferences', async (req, res, next) => {
  try {
    if (!ensureAdminSdk(res)) return;
    const preferences = sanitizeNotificationPreferences(req.body || {});
    await adminDb
      .collection('notificationPreferences')
      .doc(req.user.uid)
      .set(
        {
          userId: req.user.uid,
          ...preferences,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    res.json({
      message: 'Notification preferences saved.',
      preferences: { userId: req.user.uid, ...preferences },
    });
  } catch (error) {
    next(error);
  }
});

export default router;
