import { Router } from 'express';
import { adminAuth, adminDb, hasAdminCredentials } from '../config/firebaseAdmin.js';
import { verifyFirebaseToken } from '../middleware/authMiddleware.js';

const router = Router();

/**
 * Verifies the caller's Firebase ID token and returns authoritative session & profile state.
 */
router.get('/session', verifyFirebaseToken, async (req, res, next) => {
  try {
    const response = {
      authenticated: true,
      uid: req.user.uid,
      email: req.user.email,
      emailVerified: req.user.emailVerified,
      signInProvider: req.user.signInProvider,
      claimsRole: req.user.role,
      adminSdkConfigured: hasAdminCredentials,
      profile: null,
      pharmacistApplication: null,
    };

    if (hasAdminCredentials && adminDb) {
      const userSnap = await adminDb.collection('users').doc(req.user.uid).get();
      if (userSnap.exists) {
        response.profile = userSnap.data();
        if (response.profile?.role === 'pharmacist') {
          const appSnap = await adminDb.collection('pharmacistApplications').doc(req.user.uid).get();
          response.pharmacistApplication = appSnap.exists ? appSnap.data() : null;
        }
      }
    }

    res.json(response);
  } catch (error) {
    next(error);
  }
});

/**
 * Returns helpful security diagnostics for the signed-in user's Account Settings view.
 */
router.get('/security-summary', verifyFirebaseToken, async (req, res, next) => {
  try {
    const providers = req.user.decoded?.firebase?.identities
      ? Object.keys(req.user.decoded.firebase.identities)
      : [req.user.signInProvider];

    const summary = {
      uid: req.user.uid,
      email: req.user.email,
      emailVerified: req.user.emailVerified,
      providers,
      authTime: req.user.authTime ? new Date(req.user.authTime * 1000).toISOString() : null,
      tokenIssuedAt: req.user.decoded?.iat
        ? new Date(req.user.decoded.iat * 1000).toISOString()
        : null,
      recommendations: [],
    };

    if (!req.user.emailVerified) {
      summary.recommendations.push('Verify your email address to unlock protected care features.');
    }

    if (hasAdminCredentials && adminAuth && adminDb) {
      const [authUser, userDoc] = await Promise.all([
        adminAuth.getUser(req.user.uid),
        adminDb.collection('users').doc(req.user.uid).get(),
      ]);

      summary.providers = authUser.providerData.map((p) => p.providerId);
      summary.creationTime = authUser.metadata.creationTime;
      summary.lastSignInTime = authUser.metadata.lastSignInTime;

      const data = userDoc.exists ? userDoc.data() : null;
      if (data) {
        summary.role = data.role;
        summary.accountStatus = data.accountStatus;
        if (!data.phoneNumber) {
          summary.recommendations.push('Add a phone number for urgent medicine care alerts.');
        }
        if (data.role === 'patient' && !data.emergencyContact) {
          summary.recommendations.push('Add an emergency contact to your patient profile.');
        }
      }
    }

    res.json(summary);
  } catch (error) {
    next(error);
  }
});

export default router;
