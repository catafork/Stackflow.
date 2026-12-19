import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import adminRoutes from './routes/adminRoutes.js';
import aiRoutes from './routes/aiRoutes.js';
import analyticsRoutes from './routes/analyticsRoutes.js';
import authRoutes from './routes/authRoutes.js';
import callRoutes from './routes/callRoutes.js';
import connectionRoutes from './routes/connectionRoutes.js';
import emergencyRoutes from './routes/emergencyRoutes.js';
import healthRoutes from './routes/healthRoutes.js';
import medicalReportRoutes from './routes/medicalReportRoutes.js';
import medicineRoutes from './routes/medicineRoutes.js';
import messageRoutes from './routes/messageRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import patientRoutes from './routes/patientRoutes.js';
import pharmacistListRoutes from './routes/pharmacistListRoutes.js';
import refillRoutes from './routes/refillRoutes.js';
import reminderRoutes from './routes/reminderRoutes.js';
import userRoutes from './routes/userRoutes.js';

export function createApp() {
  const app = express();

  const allowedOrigins = (process.env.CLIENT_URL || 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.use(helmet());
  app.use(
    cors({
      origin(origin, callback) {
        const isLocalDev =
          process.env.NODE_ENV !== 'production' &&
          typeof origin === 'string' &&
          /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin);

        if (!origin || allowedOrigins.includes(origin) || isLocalDev) {
          return callback(null, true);
        }
        return callback(new Error('Origin not allowed by CORS policy.'));
      },
      credentials: true,
    })
  );
  const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: 'Too many requests from this IP. Please wait a few minutes and try again.',
      code: 'RATE_LIMIT_EXCEEDED',
    },
  });

  app.use('/api', apiLimiter);
  // Mount /api/ai before the default 1mb JSON limit so AI OCR accepts validated documents up to 22mb base64
  app.use('/api/ai', aiRoutes);

  app.use(express.json({ limit: '1mb' }));
  app.use('/api/health', healthRoutes);
  app.use('/api/auth', authRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/patients', patientRoutes);
  app.use('/api/pharmacist-lists', pharmacistListRoutes);
  app.use('/api/medicines', medicineRoutes);
  app.use('/api/reminders', reminderRoutes);
  app.use('/api/refills', refillRoutes);
  app.use('/api/analytics', analyticsRoutes);
  app.use('/api/messages', messageRoutes);
  app.use('/api/calls', callRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/connections', connectionRoutes);
  app.use('/api/emergency', emergencyRoutes);
  app.use('/api/medical-reports', medicalReportRoutes);
  app.use('/api/admin', adminRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
