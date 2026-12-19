import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dueAction, progress, responseWindow, dayKey } from '../src/utils/medicationStatus.js'
const stamp = (n) => ({ toMillis: () => n })
const row = { scheduledAt: stamp(100), status: 'scheduled' }
test('time boundaries, snooze deadline and expiry', () => {
  assert.equal(dueAction(row, 99), null)
  assert.equal(dueAction(row, 100), 'claim')
  for (const minutes of [5, 10, 15]) {
    const deadline = 100 + minutes * 60000
    const snooze = { ...row, status: 'snoozed', nextReminderAt: stamp(deadline) }
    assert.equal(dueAction(snooze, deadline - 1), null)
    assert.equal(dueAction(snooze, deadline), 'claim')
    assert.equal(dueAction(snooze, deadline + responseWindow), 'expire')
  }
  assert.equal(dueAction({ ...row, status: 'taken' }, 99999999), null)
  assert.equal(dueAction({ ...row, discontinued: true }, 100), null)
  assert.equal(dayKey(Date.parse('2030-01-01T18:15Z'), 'Asia/Kathmandu'), '2030-01-02')
})
test('confirmations exclude future and stopped outstanding reminders', () => {
  const rows = ['taken', 'skipped', 'pending_confirmation', 'unconfirmed'].map((status) => ({
    ...row,
    status,
  }))
  rows.push({ ...row, scheduledAt: stamp(200) }, { ...row, discontinued: true })
  assert.deepEqual(progress(rows, 100), { taken: 1, skipped: 1, unconfirmed: 1, total: 4 })
})
