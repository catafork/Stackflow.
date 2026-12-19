import { Router } from 'express';
import { hasAdminCredentials } from '../config/firebaseAdmin.js';

const router = Router();

router.get('/', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'medi-alarm-api',
    timestamp: new Date().toISOString(),
    firebaseProjectId: process.env.FIREBASE_PROJECT_ID || null,
    adminSdkConfigured: hasAdminCredentials,
  });
});

export default router;
