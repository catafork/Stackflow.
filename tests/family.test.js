import { test } from 'node:test'
import assert from 'node:assert/strict'
import { weekStart, summary, rangeRows } from '../src/utils/familyReport.js'
test('inclusive seven-day range and local date boundary', () => {
  assert.equal(weekStart('2028-03-03'), '2028-02-26')
  const rows = [0, 1].map((i) => ({ scheduledAt: { toMillis: () => Date.parse('2026-12-19T18:15Z') - i } }))
  assert.deepEqual(rangeRows(rows, 'Asia/Kathmandu', '2026-12-20', '2026-12-20'), [rows[0]])
})
test('empty reports have no percentage and counts exclude future doses', () => {
  assert.equal(summary([], 0).percent, null)
  const rows = ['taken', 'unconfirmed', 'skipped', 'scheduled'].map((status, i) => ({
    status,
    scheduledAt: { toMillis: () => i },
  }))
  assert.deepEqual(summary(rows, 2), { taken: 1, skipped: 1, unconfirmed: 1, total: 3, percent: 33 })
})
