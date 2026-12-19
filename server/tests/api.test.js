import assert from 'node:assert/strict';
import test from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';
import {
  EMPTY_PERMISSIONS,
  pickAllowedProfileUpdates,
  sanitizePermissions,
  validateOnboardingPayload,
} from '../src/utils/validation.js';

const app = createApp();

test('GET /api/health returns service readiness JSON', async () => {
  const res = await request(app).get('/api/health');
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.status, 'ok');
  assert.equal(res.body.service, 'medi-alarm-api');
});

test('GET /api/auth/session rejects missing Bearer token with 401', async () => {
  const res = await request(app).get('/api/auth/session');
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.code, 'AUTH_TOKEN_MISSING');
});

test('GET /api/auth/session rejects malformed token with 401 or 503', async () => {
  const res = await request(app)
    .get('/api/auth/session')
    .set('Authorization', 'Bearer invalid.jwt.token');
  assert.ok([401, 503].includes(res.statusCode));
});

test('Connection API routes require authentication', async () => {
  const redeemRes = await request(app).post('/api/connections/redeem').send({ inviteCode: 'ABC12345' });
  assert.equal(redeemRes.statusCode, 401);
  assert.equal(redeemRes.body.code, 'AUTH_TOKEN_MISSING');

  const permRes = await request(app)
    .patch('/api/connections/userA_userB/permissions')
    .send({ accessStatus: 'active' });
  assert.equal(permRes.statusCode, 401);
  assert.equal(permRes.body.code, 'AUTH_TOKEN_MISSING');
});

test('Admin routes block unauthenticated requests with 403', async () => {
  const res = await request(app).get('/api/admin/pharmacist-applications');
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.code, 'ADMIN_REQUIRED');
});

test('Onboarding validation accepts all editable profile tags equally and rejects admin escalation', () => {
  const adminAttempt = validateOnboardingPayload({
    fullName: 'Malicious User',
    phoneNumber: '+15551234567',
    profileTag: 'admin',
  });
  assert.equal(adminAttempt.valid, false);
  assert.ok(adminAttempt.errors.role);

  for (const tag of ['patient', 'family_member', 'pharmacist']) {
    const valid = validateOnboardingPayload({
      fullName: 'Dr. Alex Rivera',
      phoneNumber: '+15551234567',
      profileTag: tag,
    });
    assert.equal(valid.valid, true, `Tag ${tag} should be accepted without role barriers`);
  }
});

test('pickAllowedProfileUpdates lets users freely edit profileTag while stripping admin and accountStatus', () => {
  const validSwitch = pickAllowedProfileUpdates({
    fullName: 'Jane Doe',
    phoneNumber: '+15559876543',
    profileTag: 'pharmacist',
    accountStatus: 'suspended',
    emergencyContact: 'Bob Doe +15550001111',
  });

  assert.equal(validSwitch.fullName, 'Jane Doe');
  assert.equal(validSwitch.profileTag, 'pharmacist');
  assert.equal(validSwitch.role, 'pharmacist');
  assert.equal(validSwitch.accountStatus, undefined);

  const escalationAttempt = pickAllowedProfileUpdates({
    profileTag: 'admin',
    role: 'admin',
  });
  assert.equal(escalationAttempt.profileTag, undefined);
  assert.equal(escalationAttempt.role, undefined);
});

test('sanitizePermissions fails closed and keeps only valid boolean permission keys', () => {
  assert.deepEqual(sanitizePermissions(null), EMPTY_PERMISSIONS);
  const cleaned = sanitizePermissions({
    viewMedicines: true,
    viewReminderHistory: true,
    editMedicines: false,
    managePrescriptions: false,
    injectedAdmin: true,
  });
  assert.equal(cleaned.viewMedicines, true);
  assert.equal(cleaned.viewReminderHistory, true);
  assert.equal(cleaned.editMedicines, false);
  assert.equal(cleaned.managePrescriptions, false);
  assert.equal(cleaned.injectedAdmin, undefined);
});
