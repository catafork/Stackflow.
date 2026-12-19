import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { createApp } from '../src/app.js';
import {
  filterProfileForConnectedUser,
  generatePatientId,
  pickPatientSelfUpdates,
  validatePatientPayload,
} from '../src/utils/patientValidation.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');
const app = createApp();

test('Care profile API routes block unauthenticated requests with 401', async () => {
  const endpoints = [
    ['get', '/api/patients'],
    ['post', '/api/patients'],
    ['get', '/api/patients/user-a'],
    ['patch', '/api/patients/user-a'],
    ['patch', '/api/patients/user-a/status'],
  ];

  for (const [method, url] of endpoints) {
    const res = await request(app)[method](url);
    assert.equal(res.statusCode, 401, `${method.toUpperCase()} ${url} should require auth`);
    assert.equal(res.body.code, 'AUTH_TOKEN_MISSING');
  }
});

test('validatePatientPayload validates personal and emergency fields accurately', () => {
  const invalid = validatePatientPayload({
    fullName: 'X',
    dateOfBirth: '2099-05-01',
    phoneNumber: '123',
    email: 'invalid-email',
    address: 'Hi',
    emergencyContact: { name: '', phoneNumber: '42', relationship: '' },
  });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.fullName);
  assert.ok(invalid.errors.dateOfBirth);
  assert.ok(invalid.errors.phoneNumber);
  assert.ok(invalid.errors.email);
  assert.ok(invalid.errors.address);
  assert.ok(invalid.errors.emergencyContactName);

  const valid = validatePatientPayload({
    fullName: 'Margaret Chen',
    dateOfBirth: '1950-05-15',
    gender: 'female',
    phoneNumber: '+1 555 234 5678',
    email: 'Margaret@Example.com',
    address: '220 Pine Road, Boston',
    emergencyContact: {
      name: 'David Chen',
      phoneNumber: '+1 555 876 5432',
      relationship: 'Son',
    },
  });
  assert.equal(valid.valid, true);
  assert.equal(valid.sanitized.email, 'margaret@example.com');
  assert.equal(valid.sanitized.normalizedPhone, '15552345678');
});

test('generatePatientId produces formatted unique identifiers', () => {
  const id1 = generatePatientId();
  const id2 = generatePatientId();
  assert.match(id1, /^PAT-\d{4}-[A-F0-9]{6}$/);
  assert.notEqual(id1, id2);
});

test('pickPatientSelfUpdates strips administrative fields', () => {
  const updates = pickPatientSelfUpdates({
    fullName: 'Alice Carter',
    phoneNumber: '+1 555 111 2222',
    address: '101 Maple Ave, Springfield',
    patientId: 'PAT-HACKED',
    status: 'inactive',
    createdBy: 'someone-else',
    userId: 'other-uid',
  });

  assert.equal(updates.fullName, 'Alice Carter');
  assert.equal(updates.phoneNumber, '+1 555 111 2222');
  assert.equal(updates.address, '101 Maple Ave, Springfield');
  assert.equal(updates.patientId, undefined);
  assert.equal(updates.status, undefined);
  assert.equal(updates.createdBy, undefined);
  assert.equal(updates.userId, undefined);
});

test('filterProfileForConnectedUser fails closed and respects explicit granted permissions', () => {
  const rawProfile = {
    patientId: 'user-a',
    userId: 'user-a',
    fullName: 'Alice Carter',
    phoneNumber: '+1 555 111 2222',
    address: '101 Maple Ave',
    emergencyContact: { name: 'Mark Carter', phoneNumber: '+1 555 999 0000', relationship: 'Son' },
    status: 'active',
  };

  // Missing permissions -> fail closed
  const deniedAll = filterProfileForConnectedUser(rawProfile, {
    accessId: 'user-a_user-b',
    accessStatus: 'active',
    permissions: {},
  });
  assert.equal(deniedAll.phoneNumber, '');
  assert.equal(deniedAll.address, '');
  assert.equal(deniedAll.emergencyContact, null);

  // Explicit viewBasicInfo only
  const basicOnly = filterProfileForConnectedUser(rawProfile, {
    accessId: 'user-a_user-b',
    accessStatus: 'active',
    permissions: { viewBasicInfo: true, viewEmergencyContact: false },
  });
  assert.equal(basicOnly.phoneNumber, '+1 555 111 2222');
  assert.equal(basicOnly.emergencyContact, null);

  // Explicit emergency contact allowed
  const withEmergency = filterProfileForConnectedUser(rawProfile, {
    accessId: 'user-a_user-b',
    accessStatus: 'active',
    permissions: { viewBasicInfo: true, viewEmergencyContact: true },
  });
  assert.deepEqual(withEmergency.emergencyContact, rawProfile.emergencyContact);
});

test('Firestore and Storage rules check connection permissions instead of profile tags', () => {
  const firestoreRules = fs.readFileSync(path.join(repoRoot, 'firestore.rules'), 'utf8');
  const storageRules = fs.readFileSync(path.join(repoRoot, 'storage.rules'), 'utf8');

  // Must enforce connection + granular permission checks
  assert.match(firestoreRules, /function hasActiveConnection\(ownerId\)/);
  assert.match(firestoreRules, /function hasPermission\(ownerId, permissionKey\)/);
  assert.match(firestoreRules, /function allPermissionsFalse\(perms\)/);
  assert.match(firestoreRules, /match \/patientAccess\/\{accessId\}/);
  assert.match(firestoreRules, /match \/careInvites\/\{inviteCode\}/);
  assert.match(firestoreRules, /match \/patients\/\{ownerId\}/);

  // Must guard optional JWT token claims so missing custom claims never crash rule evaluation
  assert.match(firestoreRules, /'role' in request\.auth\.token/);
  assert.match(firestoreRules, /'email_verified' in request\.auth\.token/);

  // Must NOT grant privileges via pharmacist/family/patient profile tags
  assert.doesNotMatch(firestoreRules, /isApprovedPharmacist/);
  assert.doesNotMatch(firestoreRules, /isAssignedPharmacist/);
  assert.doesNotMatch(storageRules, /isApprovedPharmacist/);

  // Storage rules enforce connection/editProfile permissions + 5MB limit
  assert.match(storageRules, /hasActiveConnection\(ownerId\)/);
  assert.match(storageRules, /hasEditProfilePermission\(ownerId\)/);
  assert.match(storageRules, /request\.resource\.size < 5 \* 1024 \* 1024/);
});
