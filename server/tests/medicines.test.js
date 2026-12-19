import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { createApp } from '../src/app.js';
import {
  generateAuditLogId,
  generateMedicineId,
  generateScheduleId,
  hasDuplicateActiveSchedule,
  shouldAutoCompleteMedicine,
  validateMedicinePayload,
  validateSchedulePayload,
} from '../src/utils/medicineValidation.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');
const app = createApp();

test('Medicine, Schedule, and Audit API routes reject unauthenticated requests with 401', async () => {
  const endpoints = [
    ['get', '/api/medicines'],
    ['post', '/api/medicines'],
    ['get', '/api/medicines/MED-2026-AAA111'],
    ['patch', '/api/medicines/MED-2026-AAA111'],
    ['patch', '/api/medicines/MED-2026-AAA111/status'],
    ['post', '/api/medicines/MED-2026-AAA111/schedules'],
    ['patch', '/api/medicines/schedules/SCH-2026-111AAA'],
    ['get', '/api/medicines/audit/logs'],
  ];

  for (const [method, url] of endpoints) {
    const res = await request(app)[method](url);
    assert.equal(res.statusCode, 401, `${method.toUpperCase()} ${url} should require auth`);
    assert.equal(res.body.code, 'AUTH_TOKEN_MISSING');
  }
});

test('validateMedicinePayload enforces verified prescription confirmation and valid treatment dates', () => {
  const invalid = validateMedicinePayload({
    patientId: 'user-a',
    medicineName: 'Metformin',
    strength: '500 mg',
    dosageInstructions: '1 tablet twice daily',
    administrationRoute: 'Oral',
    frequency: 'Twice daily',
    startDate: '2026-12-20',
    endDate: '2026-12-01',
    prescribingInformation: { verifiedByPharmacist: false },
  });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.endDate);
  assert.ok(invalid.errors.verifiedByPharmacist);

  const valid = validateMedicinePayload({
    patientId: 'user-a',
    medicineName: 'Metformin HCl',
    genericName: 'Metformin',
    strength: '500 mg',
    dosageInstructions: 'Take 1 tablet twice daily with meals',
    administrationRoute: 'Oral',
    frequency: 'Twice daily',
    startDate: '2026-12-01',
    endDate: '2027-03-01',
    prescriptionId: 'RX-2026-0042',
    prescribingInformation: {
      prescriberName: 'Dr. Elena Morales',
      verifiedByPharmacist: true,
    },
  });
  assert.equal(valid.valid, true);
  assert.equal(valid.sanitized.prescriptionId, 'RX-2026-0042');
});

test('validateSchedulePayload enforces medicine treatment period bounds and prevents duplicate schedules', () => {
  const medicine = {
    medicineId: 'MED-2026-AAA111',
    startDate: '2026-12-01',
    endDate: '2027-01-31',
    frequency: 'Twice daily',
    dosageInstructions: '1 tablet twice daily',
  };

  const outside = validateSchedulePayload(
    {
      frequency: 'Twice daily',
      scheduledTimes: ['08:00', '20:00'],
      startDate: '2026-11-25',
      endDate: '2027-02-15',
      timezone: 'Asia/Kathmandu',
    },
    medicine
  );
  assert.equal(outside.valid, false);
  assert.ok(outside.errors.startDate);
  assert.ok(outside.errors.endDate);

  const inside = validateSchedulePayload(
    {
      frequency: 'Twice daily',
      scheduledTimes: ['20:00', '08:00', '08:00'],
      startDate: '2026-12-05',
      endDate: '2027-01-15',
      timezone: 'Asia/Kathmandu',
    },
    medicine
  );
  assert.equal(inside.valid, true);
  assert.deepEqual(inside.sanitized.scheduledTimes, ['08:00', '20:00']);

  const existing = [
    {
      scheduleId: 'SCH-1',
      scheduledTimes: ['08:00', '20:00'],
      daysOfWeek: [],
      startDate: '2026-12-01',
      endDate: '2027-01-31',
      status: 'active',
    },
  ];
  assert.equal(hasDuplicateActiveSchedule(existing, inside.sanitized), true);
  assert.equal(
    hasDuplicateActiveSchedule(existing, { ...inside.sanitized, scheduledTimes: ['09:00'] }),
    false
  );
});

test('ID generators produce properly formatted unique IDs', () => {
  assert.match(generateMedicineId(), /^MED-\d{4}-[A-F0-9]{6}$/);
  assert.match(generateScheduleId(), /^SCH-\d{4}-[A-F0-9]{6}$/);
  assert.match(generateAuditLogId(), /^LOG-[A-Z0-9]+-[A-F0-9]{10}$/);
});

test('shouldAutoCompleteMedicine respects end date and review flags', () => {
  const expired = {
    medicineId: 'MED-1',
    status: 'active',
    endDate: '2026-12-01',
    requiresPharmacistReview: false,
  };
  assert.equal(shouldAutoCompleteMedicine(expired, [], '2026-12-19'), true);
  assert.equal(
    shouldAutoCompleteMedicine({ ...expired, requiresPharmacistReview: true }, [], '2026-12-19'),
    false
  );
  assert.equal(
    shouldAutoCompleteMedicine(
      expired,
      [{ medicineId: 'MED-1', status: 'active', requiresPharmacistReview: true }],
      '2026-12-19'
    ),
    false
  );
});

test('Firestore rules gate medicines, schedules, prescriptions, and audit logs by explicit user permissions', () => {
  const firestoreRules = fs.readFileSync(path.join(repoRoot, 'firestore.rules'), 'utf8');

  assert.match(firestoreRules, /match \/medicines\/\{medicineId\}/);
  assert.match(firestoreRules, /match \/medicineSchedules\/\{scheduleId\}/);
  assert.match(firestoreRules, /match \/medicineAuditLogs\/\{logId\}/);
  assert.match(firestoreRules, /hasPermission\(resource\.data\.patientId, 'viewMedicines'\)/);
  assert.match(firestoreRules, /hasPermission\(resource\.data\.patientId, 'editMedicines'\)/);
  assert.match(firestoreRules, /hasPermission\(resource\.data\.patientId, 'managePrescriptions'\)/);
  assert.match(firestoreRules, /hasPermission\(resource\.data\.patientId, 'viewReminderHistory'\)/);
  assert.match(firestoreRules, /hasMutualFamilyPermission\(resource\.data\.patientId, 'editMedicines'\)/);
  assert.match(firestoreRules, /match \/medicineDeletionRequests\/\{requestId\}/);
  assert.match(firestoreRules, /allow update, delete:\s*if false;/);
});
