import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../src/app.js';
import {
  buildConversationId,
  generateServerMessageId,
  MAX_MESSAGE_LENGTH,
  validateMessagePayload,
} from '../src/utils/messageValidation.js';
import {
  buildPrivacySafePushContent,
  isNotificationEnabledForEvent,
} from '../src/utils/notificationTypes.js';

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

describe('Category 9 — Messaging Validation & Security Endpoints', () => {
  it('generates canonical sorted conversation IDs and unique server message IDs', () => {
    assert.equal(buildConversationId('uid_z', 'uid_a'), 'uid_a__uid_z');
    assert.equal(buildConversationId('uid_a', 'uid_z'), 'uid_a__uid_z');
    assert.throws(() => buildConversationId('same', 'same'));

    const m1 = generateServerMessageId();
    const m2 = generateServerMessageId();
    assert.ok(m1.startsWith('MSG-'));
    assert.notEqual(m1, m2);
  });

  it('validates message size and strips sensitive prescription fields from medicineContext', () => {
    assert.equal(validateMessagePayload({ text: '' }).valid, false);
    assert.equal(
      validateMessagePayload({ text: 'a'.repeat(MAX_MESSAGE_LENGTH + 5) }).valid,
      false
    );

    const parsed = validateMessagePayload({
      text: 'Please take evening dose',
      messageType: 'schedule_update',
      medicineContext: {
        medicineName: 'Lisinopril 10mg',
        scheduledTime: '7:00 PM',
        prescriptionId: 'RX-PRIVATE',
      },
    });
    assert.equal(parsed.valid, true);
    assert.equal(parsed.value.messageType, 'schedule_update');
    assert.equal(parsed.value.medicineContext.medicineName, 'Lisinopril 10mg');
    assert.equal(parsed.value.medicineContext.prescriptionId, undefined);
  });

  it('integrates with Category 8 message notification preferences and privacy-safe push previews', () => {
    assert.equal(
      isNotificationEnabledForEvent('new_message', 'message', { messageNotifications: true }),
      true
    );
    assert.equal(
      isNotificationEnabledForEvent('new_message', 'message', { messageNotifications: false }),
      false
    );

    const preview = buildPrivacySafePushContent({
      title: 'New Message',
      message: 'Sensitive insulin dosage note',
      category: 'message',
      eventType: 'new_message',
      hideSensitivePushPreviews: true,
    });
    assert.ok(!preview.body.includes('insulin'));
  });

  it('rejects unauthenticated access to all messaging API endpoints', async () => {
    const endpoints = [
      ['GET', '/api/messages/conversations'],
      ['GET', '/api/messages/conversations/peer123/messages'],
      ['POST', '/api/messages/conversations/peer123/messages'],
      ['POST', '/api/messages/conversations/peer123/read'],
    ];

    for (const [method, path] of endpoints) {
      const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: method === 'POST' ? JSON.stringify({ text: 'Hello' }) : undefined,
      });
      assert.equal(res.status, 401, `Expected 401 for ${method} ${path}`);
    }
  });
});
