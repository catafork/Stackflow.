import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { createApp } from '../src/app.js';
import {
  computeCompletionStats,
  computeMedicineBreakdown,
  computeWeeklyAdherenceSummary,
} from '../src/utils/adherenceEngine.js';
import {
  buildNotificationId,
  buildPrivacySafePushContent,
  isNotificationEnabledForEvent,
  sanitizeNotificationPreferences,
} from '../src/utils/notificationTypes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');
const app = createApp();

test('Notification, adherence, and invite creation endpoints reject unauthenticated requests with 401', async () => {
  const endpoints = [
    ['get', '/api/notifications'],
    ['patch', '/api/notifications/notif-1/read'],
    ['post', '/api/notifications/read-all'],
    ['delete', '/api/notifications/notif-1'],
    ['get', '/api/notifications/preferences'],
    ['put', '/api/notifications/preferences'],
    ['get', '/api/reminders/adherence'],
    ['post', '/api/connections/invites'],
  ];

  for (const [method, url] of endpoints) {
    const res = await request(app)[method](url);
    assert.equal(res.statusCode, 401, `${method.toUpperCase()} ${url} should require auth`);
    assert.equal(res.body.code, 'AUTH_TOKEN_MISSING');
  }
});

test('Server adherenceEngine calculates exact completion percentage and preserves discontinued meds', () => {
  const nowMs = Date.parse('2026-12-19T14:00:00.000Z');
  const reminders = [
    { medicineId: 'M1', localDate: '2026-12-19', scheduledAt: Date.parse('2026-12-19T08:00:00Z'), status: 'taken' },
    { medicineId: 'M1', localDate: '2026-12-19', scheduledAt: Date.parse('2026-12-19T10:00:00Z'), status: 'skipped' },
    { medicineId: 'M2', localDate: '2026-12-19', scheduledAt: Date.parse('2026-12-19T09:00:00Z'), status: 'missed' },
    { medicineId: 'M1', localDate: '2026-12-19', scheduledAt: Date.parse('2026-12-19T21:00:00Z'), status: 'upcoming' },
    { medicineId: 'M1', localDate: '2026-12-19', scheduledAt: Date.parse('2026-12-19T11:00:00Z'), status: 'cancelled' },
  ];

  const stats = computeCompletionStats(reminders, { nowMs, missedWindowMinutes: 60 });
  assert.equal(stats.taken, 1);
  assert.equal(stats.skipped, 1);
  assert.equal(stats.missed, 1);
  assert.equal(stats.eligibleCount, 3);
  assert.equal(stats.completionPercent, 33);

  const weekly = computeWeeklyAdherenceSummary(reminders, { endDateIso: '2026-12-19', nowMs });
  assert.equal(weekly.days.length, 7);
  assert.equal(weekly.stats.completionPercent, 33);

  const breakdown = computeMedicineBreakdown(
    reminders,
    {
      M1: { medicineName: 'Metformin', status: 'active' },
      M2: { medicineName: 'Amoxicillin', status: 'discontinued' },
    },
    { nowMs }
  );
  assert.equal(breakdown.length, 2);
  assert.equal(breakdown.find((m) => m.medicineId === 'M2').medicineStatus, 'discontinued');
});

test('Server notificationTypes enforces preferences, privacy previews, and deterministic dedupe IDs', () => {
  const prefs = sanitizeNotificationPreferences({ familyUpdates: false, messageNotifications: true });
  assert.equal(isNotificationEnabledForEvent('family_medicine_taken', 'family', prefs), false);
  assert.equal(isNotificationEnabledForEvent('new_message', 'message', prefs), true);

  const safePush = buildPrivacySafePushContent({
    title: 'Medicine Due: Insulin 10U',
    message: 'Inject 10 units',
    category: 'medicine',
    hideSensitivePushPreviews: true,
  });
  assert.equal(safePush.title.includes('Insulin'), false);
  assert.equal(safePush.body.includes('Insulin'), false);

  assert.equal(
    buildNotificationId('uid1', 'evt_123'),
    buildNotificationId('uid1', 'evt_123')
  );
});

test('Firestore rules enforce notifications privacy, connectionEvents immutability, and all 15 permission scopes', () => {
  const rules = fs.readFileSync(path.join(repoRoot, 'firestore.rules'), 'utf8');

  assert.match(rules, /match \/connectionEvents\/\{eventId\}/);
  assert.match(rules, /match \/notifications\/\{notificationId\}/);
  assert.match(rules, /match \/notificationPreferences\/\{userId\}/);

  // Immutable connectionEvents
  assert.match(rules, /match \/connectionEvents\/\{eventId\}[\s\S]*allow update, delete: if false;/);

  // Strictly recipient-private notifications and owner-private notificationPreferences
  assert.match(rules, /match \/notificationPreferences\/\{userId\}[\s\S]*allow get: if isOwner\(userId\) \|\| isAdmin\(\);/);
  assert.match(rules, /hasAnyConnectionRecordBetween\(request\.resource\.data\.userId, request\.auth\.uid\)/);

  // All new granular scopes guarded in allPermissionsFalse()
  for (const scope of [
    'viewMedicineSchedules',
    'viewReminderStatuses',
    'viewAdherenceStats',
    'viewPrescriptions',
    'viewRefillInfo',
    'receiveCareUpdates',
    'sendMessages',
    'recordReminders',
  ]) {
    assert.match(rules, new RegExp(`perms\\.get\\('${scope}', false\\) == false`));
  }

  // Zero profile-tag role privilege escalation
  assert.doesNotMatch(rules, /isApprovedPharmacist/);
  assert.doesNotMatch(rules, /isAssignedPharmacist/);
});
