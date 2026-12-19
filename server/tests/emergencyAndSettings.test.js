import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createApp } from '../src/app.js';
import {
  generateEmergencyContactId,
  validateEmergencyContactPayload,
} from '../src/utils/emergencyValidation.js';
import { pickAllowedProfileUpdates } from '../src/utils/validation.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
let server;
let baseUrl;

before(async () => {
  const app = createApp();
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

describe('Emergency & Contact System + Settings & Accessibility — Server & Rules', () => {
  it('validates emergency contact payloads and generates unique EMG IDs', () => {
    const id = generateEmergencyContactId();
    assert.match(id, /^EMG-/);

    const bad = validateEmergencyContactPayload({
      fullName: 'X',
      phoneNumber: '12',
      email: 'invalid',
    });
    assert.equal(bad.valid, false);
    assert.ok(bad.errors.fullName);
    assert.ok(bad.errors.phoneNumber);
    assert.ok(bad.errors.email);

    const good = validateEmergencyContactPayload({
      fullName: 'Hari Bahadur',
      relationship: 'Brother',
      phoneNumber: '+977 9801122334',
      email: 'hari@example.com',
      priority: 'primary',
    });
    assert.equal(good.valid, true);
    assert.equal(good.sanitized.priority, 'primary');
    assert.equal(good.sanitized.fullName, 'Hari Bahadur');
  });

  it('allows editable profile tags and optional username while stripping immutable admin fields', () => {
    const updates = pickAllowedProfileUpdates({
      fullName: 'Sana Ansari',
      username: 'sana_care',
      profileTag: 'pharmacist',
      accountStatus: 'suspended',
      userId: 'attacker-uid',
      verificationStatus: 'approved',
    });

    assert.equal(updates.fullName, 'Sana Ansari');
    assert.equal(updates.username, 'sana_care');
    assert.equal(updates.profileTag, 'pharmacist');
    assert.equal(updates.accountStatus, undefined);
    assert.equal(updates.userId, undefined);
    assert.equal(updates.verificationStatus, undefined);
  });

  it('blocks unauthenticated requests to emergency contact and session revocation API routes', async () => {
    const checks = [
      ['GET', '/api/emergency/contacts'],
      ['POST', '/api/emergency/contacts'],
      ['PATCH', '/api/emergency/contacts/EMG-1'],
      ['DELETE', '/api/emergency/contacts/EMG-1'],
      ['POST', '/api/users/revoke-sessions'],
    ];

    for (const [method, endpoint] of checks) {
      const res = await fetch(`${baseUrl}${endpoint}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: method === 'GET' ? undefined : JSON.stringify({}),
      });
      assert.equal(res.status, 401, `Expected 401 for unauthenticated ${method} ${endpoint}`);
    }
  });

  it('enforces owner & explicit viewEmergencyContact Firestore rules for emergencyContacts, userSettings, and privacySettings', () => {
    const rulesPath = path.resolve(__dirname, '../../firestore.rules');
    const rulesText = fs.readFileSync(rulesPath, 'utf8');

    assert.ok(rulesText.includes('match /emergencyContacts/{contactId}'));
    assert.ok(rulesText.includes("hasPermission(resource.data.ownerId, 'viewEmergencyContact')"));
    assert.ok(rulesText.includes('match /userSettings/{userId}'));
    assert.ok(rulesText.includes("request.resource.data.theme in ['light', 'dark', 'system']"));
    assert.ok(
      rulesText.includes("request.resource.data.fontSize in ['small', 'default', 'large', 'xlarge']")
    );
    assert.ok(rulesText.includes("request.resource.data.language in ['en', 'ne']"));
    assert.ok(rulesText.includes('match /privacySettings/{userId}'));
    assert.ok(rulesText.includes("hasPermission(resource.data.userId, 'viewAdherenceStats')"));
    assert.ok(rulesText.includes("hasPermission(resource.data.patientId, 'viewAdherenceStats')"));
    assert.ok(rulesText.includes("hasPermission(resource.data.userId, 'viewRefillInfo')"));
  });
});
