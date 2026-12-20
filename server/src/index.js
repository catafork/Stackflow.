import 'dotenv/config';
import { createApp } from './app.js';
import { hasAdminCredentials } from './config/firebaseAdmin.js';
import { runReminderSweep } from './services/reminderProcessor.js';

const PORT = Number(process.env.PORT) || 5000;
const app = createApp();

const host = process.env.FIREBASE_AUTH_EMULATOR_HOST ? '127.0.0.1' : undefined;
app.listen(PORT, host, () => {
  console.log(`Medi Reminder Express server running on http://localhost:${PORT}`);
  console.log(
    `Firebase Admin SDK credentials: ${
      hasAdminCredentials
        ? 'CONFIGURED (full admin operations enabled)'
        : 'NOT CONFIGURED (token signature verification active; add serviceAccountKey.json for admin operations)'
    }`
  );

  if (hasAdminCredentials && process.env.ENABLE_REMINDER_WORKER === 'true') {
    const intervalMs = Math.max(30000, Number(process.env.REMINDER_WORKER_INTERVAL_MS) || 60000);
    console.log(`Background reminder worker active (every ${Math.round(intervalMs / 1000)}s)`);
    setInterval(() => {
      runReminderSweep().catch((err) => {
        console.error('Background reminder sweep error:', err.message);
      });
    }, intervalMs);
  }
});
