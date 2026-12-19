import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createApp } from '../src/app.js';
import {
  computeRangeAnalytics,
  resolveDateRangePreset,
} from '../src/utils/analyticsEngine.js';
import {
  buildRefillNotificationDedupeKey,
  computeInventoryProjection,
} from '../src/utils/refillEngine.js';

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

describe('Refills & Analytics — Server Engines, Security Rules & API Auth', () => {
  it('computes accurate refill projections and deduplication keys on server', () => {
    const proj = computeInventoryProjection({
      inventory: {
        availableQuantity: 20,
        unit: 'tablets',
        quantityPerDose: 1,
        thresholdType: 'days',
        thresholdDays: 5,
      },
      medicine: { id: 'MED-1', status: 'active', frequency: 'Twice daily' },
      schedules: [
        { medicineId: 'MED-1', frequency: 'Twice daily', scheduledTimes: ['08:00', '20:00'], status: 'active' },
      ],
      todayIso: '2026-12-19',
    });
    assert.equal(proj.estimatedDailyConsumption, 2);
    assert.equal(proj.estimatedDaysRemaining, 10);
    assert.equal(proj.estimatedRunOutDate, '2026-12-29');
    assert.equal(proj.refillStatus, 'sufficient');

    const prn = computeInventoryProjection({
      inventory: { availableQuantity: 10, unit: 'tablets', thresholdType: 'days', thresholdDays: 5 },
      medicine: { id: 'MED-2', status: 'active', frequency: 'As needed (PRN)' },
      schedules: [],
      todayIso: '2026-12-19',
    });
    assert.equal(prn.refillStatus, 'estimate_unavailable');
    assert.equal(prn.estimatedRunOutDate, null);

    const key = buildRefillNotificationDedupeKey({
      medicineId: 'MED-1',
      lastRefillDate: '2026-12-10',
      refillStatus: 'refill_required',
    });
    assert.equal(key, 'refill_MED-1_2026-12-10_refill_required');
  });

  it('computes exact server analytics with deduplication and date presets', () => {
    const range = resolveDateRangePreset('this_week', '2026-12-19');
    assert.equal(range.startDate, '2026-12-13');
    assert.equal(range.endDate, '2026-12-19');

    const analytics = computeRangeAnalytics({
      reminders: [
        { reminderId: 'r1', medicineId: 'm1', localDate: '2026-12-18', status: 'taken', scheduledAt: new Date('2026-12-18T08:00:00Z') },
        { reminderId: 'r1', medicineId: 'm1', localDate: '2026-12-18', status: 'taken', scheduledAt: new Date('2026-12-18T08:00:00Z') },
        { reminderId: 'r2', medicineId: 'm1', localDate: '2026-12-18', status: 'missed', scheduledAt: new Date('2026-12-18T20:00:00Z') },
      ],
      medicines: [{ id: 'm1', medicineId: 'm1', medicineName: 'Aspirin', status: 'active' }],
      projectedInventory: [],
      startDate: '2026-12-13',
      endDate: '2026-12-19',
      nowMs: new Date('2026-12-19T12:00:00Z').getTime(),
    });
    assert.equal(analytics.summary.taken, 1);
    assert.equal(analytics.summary.missed, 1);
    assert.equal(analytics.summary.completionPercent, 50);
  });

  it('rejects unauthenticated access to all refill and analytics API routes', async () => {
    const checks = [
      ['GET', '/api/refills'],
      ['POST', '/api/refills/MED-1/refill'],
      ['POST', '/api/refills/MED-1/adjust'],
      ['GET', '/api/analytics/summary'],
      ['GET', '/api/analytics/export'],
    ];
    for (const [method, endpoint] of checks) {
      const res = await fetch(`${baseUrl}${endpoint}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: method === 'POST' ? JSON.stringify({ quantityAdded: 10 }) : undefined,
      });
      assert.equal(res.status, 401, `Expected 401 for ${method} ${endpoint}`);
    }
  });

  it('enforces Firestore rules for inventory, immutable history, and server-only summaries', () => {
    const rulesPath = path.resolve(__dirname, '../../firestore.rules');
    const rules = fs.readFileSync(rulesPath, 'utf8');
    assert.ok(rules.includes('match /medicineInventory/{inventoryId}'));
    assert.ok(rules.includes('match /medicineRefillHistory/{refillId}'));
    assert.ok(rules.includes('match /inventoryAdjustments/{adjustmentId}'));
    assert.ok(rules.includes('match /adherenceSummaries/{summaryId}'));
    assert.ok(rules.includes('match /analyticsSummaries/{summaryId}'));
    assert.ok(rules.includes("hasPermission(resource.data.userId, 'manageRefills')"));
    assert.ok(rules.includes("perms.get('exportReports', false) == false"));
  });
});
