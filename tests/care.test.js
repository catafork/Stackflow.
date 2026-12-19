import { test } from 'node:test'
import assert from 'node:assert/strict'
import { analytics, attention, supply, startMs, validRange } from '../src/utils/care.js'
const zone = 'Asia/Kathmandu'
const now = startMs('2030-01-02', zone)
const dose = (status, time) => ({ status, scheduledAt: { toMillis: () => time } })
test('attention ranks help before unanswered and upcoming', () => {
  const input = {
    help: [{ status: 'pending' }],
    doses: [dose('scheduled', now + 1), dose('unconfirmed', now - 1)],
    prescriptions: [],
  }
  assert.deepEqual(
    attention(input, now).reasons.map((r) => r.rank),
    [0, 1, 4],
  )
  input.help = []
  assert.equal(attention(input, now).first.rank, 1)
  input.doses = []
  assert.equal(attention(input, now).first.rank, 5)
})
test('supply uses recorded balance and the current schedule across revisions', () => {
  const rx = {
    stock: { remaining: '0.3', status: 'tracking', hours: 72 },
    quantity: '0.1',
    version: 1,
    instants: [1, 2, 3, 4],
  }
  assert.equal(supply(rx, 0).firstShort, 4)
  assert.equal(supply({ ...rx, version: 2 }, 0).firstShort, 4)
  assert.equal(supply({ ...rx, discontinued: true }, 0), null)
  assert.equal(supply({ ...rx, stock: undefined }, 0), null)
})
test('time zone, report spans, denominators and unanswered slots', () => {
  assert.equal(new Date(now).toISOString(), '2030-01-01T18:15:00.000Z')
  assert.equal(validRange('2030-01-01', '2030-02-01', '2030-02-02'), false)
  assert.equal(
    startMs('2030-03-11', 'America/New_York') - startMs('2030-03-10', 'America/New_York'),
    23 * 3600000,
  )
  const report = analytics(
    [dose('unconfirmed', now - 86400000), dose('taken', now), dose('scheduled', now + 1)],
    zone,
    now,
  )
  assert.deepEqual(
    report.days.map((d) => d.percent),
    [0, 100],
  )
  assert.deepEqual(report.slots, [{ time: '00:00', total: 2, count: 1 }])
})
