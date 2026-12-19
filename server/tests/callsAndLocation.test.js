import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createApp } from '../src/app.js';
import {
  buildGoogleMapsUrl,
  buildIceServerConfig,
  GOOGLE_MAPS_QUERY_PREFIX,
  isValidCallStatusTransition,
  validateLocationPayload,
} from '../src/utils/callValidation.js';
import { validateMessagePayload } from '../src/utils/messageValidation.js';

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

describe('Voice/Video Calling & Google Maps Location Sharing — Server Validation & Security', () => {
  it('validates call status state machine transitions and locks terminal states', () => {
    assert.equal(isValidCallStatusTransition('ringing', 'accepted'), true);
    assert.equal(isValidCallStatusTransition('accepted', 'connecting'), true);
    assert.equal(isValidCallStatusTransition('connecting', 'connected'), true);
    assert.equal(isValidCallStatusTransition('connected', 'ended'), true);
    assert.equal(isValidCallStatusTransition('ended', 'ringing'), false);
    assert.equal(isValidCallStatusTransition('rejected', 'connected'), false);
    assert.equal(isValidCallStatusTransition('missed', 'accepted'), false);
  });

  it('generates valid Google Maps URLs and validates location message payloads', () => {
    const url = buildGoogleMapsUrl(27.717245, 85.32396);
    assert.equal(url, `${GOOGLE_MAPS_QUERY_PREFIX}27.717245,85.32396`);
    assert.throws(() => buildGoogleMapsUrl(120, 85));

    const bad = validateLocationPayload({
      latitude: 27.7172,
      longitude: 85.324,
      mapsUrl: 'https://malicious.site/?q=1,2',
    });
    assert.equal(bad.valid, false);

    const msgCheck = validateMessagePayload({
      text: '',
      messageType: 'location',
      location: {
        latitude: 27.717245,
        longitude: 85.32396,
        accuracyMeters: 15,
        label: 'Hospital Main Gate',
      },
    });
    assert.equal(msgCheck.valid, true);
    assert.equal(msgCheck.value.messageType, 'location');
    assert.equal(msgCheck.value.location.mapsUrl, url);
    assert.ok(msgCheck.value.text.includes('27.71724'));
  });

  it('mints short-lived HMAC-SHA1 TURN credentials server-side without exposing TURN_SHARED_SECRET', () => {
    const defaultCfg = buildIceServerConfig('user_123', {});
    assert.equal(defaultCfg.turnConfigured, false);
    assert.ok(defaultCfg.iceServers[0].urls[0].startsWith('stun:'));

    const secret = 'super-secret-coturn-key-do-not-leak';
    const fixedNow = 1760000000;
    const turnCfg = buildIceServerConfig(
      'user_123',
      {
        TURN_URLS: 'turn:turn.medireminder.app:3478?transport=udp',
        TURN_SHARED_SECRET: secret,
        TURN_CREDENTIAL_TTL_SECONDS: '1800',
      },
      fixedNow
    );

    assert.equal(turnCfg.turnConfigured, true);
    assert.equal(turnCfg.ttlSeconds, 1800);
    assert.equal(turnCfg.iceServers.length, 2);

    const turnEntry = turnCfg.iceServers[1];
    assert.equal(turnEntry.username, `${fixedNow + 1800}:user_123`);
    const expectedHmac = crypto
      .createHmac('sha1', secret)
      .update(turnEntry.username)
      .digest('base64');
    assert.equal(turnEntry.credential, expectedHmac);
    assert.ok(!JSON.stringify(turnCfg).includes(secret));
  });

  it('rejects unauthenticated requests to all call signaling/ICE endpoints with 401', async () => {
    const endpoints = [
      ['GET', '/api/calls/ice-servers'],
      ['POST', '/api/calls/notify'],
      ['POST', '/api/calls/CALL-TEST-1/cleanup'],
    ];

    for (const [method, endpoint] of endpoints) {
      const res = await fetch(`${baseUrl}${endpoint}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: method === 'POST' ? JSON.stringify({ callId: 'CALL-TEST-1' }) : undefined,
      });
      assert.equal(res.status, 401, `Expected 401 for ${method} ${endpoint}`);
    }
  });

  it('enforces connection-based calling and Google Maps location rules in firestore.rules', () => {
    const rules = fs.readFileSync(rulesPath, 'utf8');
    assert.ok(rules.includes('match /calls/{callId}'));
    assert.ok(rules.includes('match /offerCandidates/{candidateId}'));
    assert.ok(rules.includes('match /answerCandidates/{candidateId}'));
    assert.ok(rules.includes('hasMessagingPermissionBetween(request.auth.uid, request.resource.data.receiverId)'));
    assert.ok(rules.includes('isTerminalCallStatus(resource.data.status)'));
    assert.ok(rules.includes("'location'"));
    assert.ok(rules.includes('https://www\\\\.google\\\\.com/maps/search/\\\\?api=1&query='));
  });
});
