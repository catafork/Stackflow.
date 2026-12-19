import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createApp } from '../src/app.js';
import {
  buildQrImportUrl,
  buildSanitizedImportResponse,
  decryptShareSecretForOwner,
  encryptShareSecretForOwner,
  generateQrToken,
  generateSixDigitCode,
  hashShareCredential,
  isValidQrToken,
  isValidSixDigitCode,
  validatePharmacistListPayload,
} from '../src/utils/pharmacistListValidation.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rulesPath = path.resolve(__dirname, '../../firestore.rules');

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

describe('Pharmacist Dashboard & QR / 6-Digit Medicine List Import — Server Security & Rules', () => {
  it('generates cryptographically valid 6-digit codes, opaque QR tokens, HMAC hashes, and owner-only AES-256-GCM blobs', () => {
    const code = generateSixDigitCode();
    const token = generateQrToken();
    assert.equal(isValidSixDigitCode(code), true);
    assert.equal(isValidQrToken(token), true);

    const testEnv = { SHARE_CODE_PEPPER: 'test-server-only-pepper-secret' };
    const codeHash = hashShareCredential('code', code, testEnv);
    const tokenHash = hashShareCredential('token', token, testEnv);

    // 64-char hex SHA-256 HMAC digests, never containing plaintext code/token/pepper
    assert.match(codeHash, /^[a-f0-9]{64}$/);
    assert.match(tokenHash, /^[a-f0-9]{64}$/);
    assert.notEqual(codeHash, tokenHash);
    assert.ok(!codeHash.includes(code));

    const encrypted = encryptShareSecretForOwner({ code, qrToken: token }, testEnv);
    assert.ok(!encrypted.includes(code));
    assert.ok(!encrypted.includes(token));

    const decrypted = decryptShareSecretForOwner(encrypted, testEnv);
    assert.deepEqual(decrypted, { code, qrToken: token });

    // Wrong pepper cannot decrypt
    assert.equal(decryptShareSecretForOwner(encrypted, { SHARE_CODE_PEPPER: 'wrong-key' }), null);

    // QR URL contains ONLY opaque importToken (never listId or Firebase UIDs)
    const qrUrl = buildQrImportUrl(token, 'https://medireminder.app');
    assert.equal(qrUrl, `https://medireminder.app/medicines?importToken=${encodeURIComponent(token)}`);
  });

  it('validates multi-medicine lists without inventing missing clinical fields and strips internal IDs on import', () => {
    assert.equal(validatePharmacistListPayload({ medicines: [] }).valid, false);
    assert.equal(
      validatePharmacistListPayload({ medicines: [{ medicineName: 'A' }] }).valid,
      false
    );

    const parsed = validatePharmacistListPayload({
      title: 'Evening Care Kit',
      pharmacyName: 'Everest Pharmacy',
      medicines: [
        {
          medicineName: 'Amoxicillin',
          strength: '500 mg',
          dosageForm: 'Capsule',
          dosageInstructions: '1 capsule',
          frequency: 'Twice daily',
          administrationTimes: ['08:00', '20:00'],
          duration: '7 days',
          foodInstruction: 'After food',
        },
        {
          // Deliberately omits optional/clinical fields — server must NOT invent them
          medicineName: 'Zinc Tablet',
        },
      ],
    });

    assert.equal(parsed.valid, true);
    assert.equal(parsed.value.medicines.length, 2);
    assert.equal(parsed.value.medicines[1].strength, '');
    assert.equal(parsed.value.medicines[1].frequency, '');
    assert.deepEqual(parsed.value.medicines[1].administrationTimes, []);

    const sanitized = buildSanitizedImportResponse({
      codeId: 'SECRET_HASH',
      listId: 'PLST-INTERNAL-ID',
      createdBy: 'UID_PHARMACIST_PRIVATE',
      encryptedShare: 'SECRET_BLOB',
      listTitle: parsed.value.title,
      pharmacyName: parsed.value.pharmacyName,
      pharmacistDisplayName: 'Maya',
      medicinesSnapshot: parsed.value.medicines,
    });

    assert.equal(sanitized.title, 'Evening Care Kit');
    assert.equal(sanitized.medicines.length, 2);
    assert.equal(sanitized.listId, undefined);
    assert.equal(sanitized.createdBy, undefined);
    assert.equal(sanitized.codeId, undefined);
    assert.equal(sanitized.encryptedShare, undefined);
  });

  it('rejects unauthenticated requests to all pharmacist list & import endpoints with 401', async () => {
    const endpoints = [
      ['GET', '/api/pharmacist-lists'],
      ['POST', '/api/pharmacist-lists'],
      ['PATCH', '/api/pharmacist-lists/PLST-1'],
      ['DELETE', '/api/pharmacist-lists/PLST-1'],
      ['GET', '/api/pharmacist-lists/PLST-1/share'],
      ['POST', '/api/pharmacist-lists/PLST-1/share'],
      ['POST', '/api/pharmacist-lists/PLST-1/revoke'],
      ['POST', '/api/pharmacist-lists/import/resolve'],
    ];

    for (const [method, endpoint] of endpoints) {
      const res = await fetch(`${baseUrl}${endpoint}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: ['POST', 'PATCH'].includes(method) ? JSON.stringify({ code: '123456' }) : undefined,
      });
      assert.equal(res.status, 401, `Expected 401 for ${method} ${endpoint}`);
    }
  });

  it('enforces owner-only list management and non-listable active-only share credentials in firestore.rules', () => {
    const rules = fs.readFileSync(rulesPath, 'utf8');
    assert.ok(rules.includes('match /pharmacistMedicineLists/{listId}'));
    assert.ok(rules.includes('match /medicineShareCodes/{codeId}'));
    assert.ok(rules.includes('match /medicineShareTokens/{tokenId}'));
    assert.ok(rules.includes('resource.data.createdBy == request.auth.uid'));
    assert.ok(rules.includes('codeId.size() == 64'));
    assert.ok(rules.includes("resource.data.status == 'active'"));
    assert.ok(rules.includes('resource.data.expiresAt > request.time'));
    // Ensure existing permission architecture remained untouched
    assert.ok(!rules.includes('hasMutualFamilyPermission'));
  });
});
