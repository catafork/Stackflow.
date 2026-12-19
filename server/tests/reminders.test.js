import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { createApp } from '../src/app.js';
import {
  buildReminderId,
  computeEffectiveReminderStatus,
  computeExpectedReminders,
  doesScheduleMatchDate,
  localDateTimeToUtcDate,
  sanitizeReminderPreferences,
} from '../src/utils/reminderEngine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');
const app = createApp();

test('Reminder API routes reject unauthenticated requests with 401', async () => {
  const endpoints = [
    ['get', '/api/reminders'],
    ['post', '/api/reminders/sync'],
    ['post', '/api/reminders/SCH-1_2026-12-19_0800/action'],
    ['get', '/api/reminders/preferences'],
    ['put', '/api/reminders/preferences'],
    ['post', '/api/reminders/tokens'],
    ['delete', '/api/reminders/tokens/uid_1234'],
  ];

  for (const [method, url] of endpoints) {
    const res = await request(app)[method](url);
    assert.equal(res.statusCode, 401, `${method.toUpperCase()} ${url} should require auth`);
    assert.equal(res.body.code, 'AUTH_TOKEN_MISSING');
  }
});

test('Server reminderEngine computes exact UTC trigger instants across IANA timezones', () => {
  const ktm = localDateTimeToUtcDate('2026-12-19', '08:00', 'Asia/Kathmandu');
  assert.equal(ktm.toISOString(), '2026-12-19T02:15:00.000Z');

  const utc = localDateTimeToUtcDate('2026-12-19', '08:00', 'UTC');
  assert.equal(utc.toISOString(), '2026-12-19T08:00:00.000Z');
});

test('Server reminderEngine generates deterministic duplicate-free reminders and respects schedule rules', () => {
  const med = {
    medicineId: 'MED-1',
    patientId: 'user-a',
    startDate: '2026-12-01',
    endDate: '2026-12-31',
    status: 'active',
  };
  const stoppedMed = { ...med, medicineId: 'MED-2', status: 'completed' };

  const schedules = [
    {
      scheduleId: 'SCH-A',
      medicineId: 'MED-1',
      patientId: 'user-a',
      frequency: 'Twice daily',
      scheduledTimes: ['08:00', '20:00', '08:00'],
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      timezone: 'UTC',
      status: 'active',
    },
    {
      scheduleId: 'SCH-B',
      medicineId: 'MED-2',
      patientId: 'user-a',
      frequency: 'Once daily',
      scheduledTimes: ['09:00'],
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      timezone: 'UTC',
      status: 'active',
    },
  ];

  const nowMs = Date.parse('2026-12-19T08:30:00.000Z');
  const expected = computeExpectedReminders({
    schedules,
    medicineMap: { 'MED-1': med, 'MED-2': stoppedMed },
    defaultTimezone: 'UTC',
    missedWindowMinutes: 60,
    nowMs,
    daysBack: 0,
    daysAhead: 0,
  });

  assert.equal(expected.length, 2);
  assert.equal(expected[0].reminderId, buildReminderId('SCH-A', '2026-12-19', '08:00'));
  assert.equal(expected[0].initialStatus, 'due');
  assert.equal(expected[1].initialStatus, 'upcoming');

  // Custom every 3 days check
  const every3 = {
    ...schedules[0],
    frequency: 'Custom',
    customFrequency: 'Every 3 days',
    startDate: '2026-12-10',
  };
  assert.equal(doesScheduleMatchDate(every3, med, '2026-12-10'), true);
  assert.equal(doesScheduleMatchDate(every3, med, '2026-12-12'), false);
  assert.equal(doesScheduleMatchDate(every3, med, '2026-12-13'), true);
});

test('Server reminderEngine enforces missed cutoff and sanitizes preferences safely', () => {
  const scheduledAt = Date.parse('2026-12-19T08:00:00.000Z');
  assert.equal(
    computeEffectiveReminderStatus(
      { status: 'due', scheduledAt },
      { nowMs: scheduledAt + 65 * 60000, missedWindowMinutes: 60 }
    ),
    'missed'
  );

  const prefs = sanitizeReminderPreferences({
    snoozeDurationMinutes: 999,
    maxSnoozeAttempts: -5,
    soundTone: 'invalid_tone',
    timezone: 'Invalid/Zone',
  });
  assert.equal(prefs.snoozeDurationMinutes, 10);
  assert.equal(prefs.maxSnoozeAttempts, 3);
  assert.equal(prefs.soundTone, 'gentle_chime');
  assert.equal(prefs.timezone, 'UTC');
});

test('Firestore security rules protect reminders, preferences, immutable events, and private FCM tokens', () => {
  const rules = fs.readFileSync(path.join(repoRoot, 'firestore.rules'), 'utf8');

  assert.match(rules, /match \/medicineReminders\/\{reminderId\}/);
  assert.match(rules, /match \/reminderPreferences\/\{userId\}/);
  assert.match(rules, /match \/reminderEvents\/\{eventId\}/);
  assert.match(rules, /match \/notificationTokens\/\{tokenId\}/);

  // Explicit separate permission required to record Taken/Skipped/Snooze for another user
  assert.match(rules, /hasPermission\(resource\.data\.userId, 'recordReminders'\)/);
  assert.match(rules, /perms\.get\('recordReminders', false\) == false/);

  // Terminal states (taken/skipped) cannot be overwritten, and confirmedBy must equal auth UID
  assert.match(rules, /!\(resource\.data\.status in \['taken', 'skipped'\]\)/);
  assert.match(rules, /request\.resource\.data\.confirmedBy == request\.auth\.uid/);

  // Immutable reminderEvents
  assert.match(rules, /match \/reminderEvents\/\{eventId\}[\s\S]*allow update, delete: if false;/);

  // Cloud Functions files exist
  assert.equal(fs.existsSync(path.join(repoRoot, 'functions/index.js')), true);
  assert.equal(fs.existsSync(path.join(repoRoot, 'client/public/firebase-messaging-sw.js')), true);
});
