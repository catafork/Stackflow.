import { test } from 'node:test'
import assert from 'node:assert/strict'
import { plan, changes, occurrenceId, stateOf, DEFAULT_ZONE } from '../src/utils/medicationScheduler.js'

const fields = {
  medicine: 'Test only',
  dosage: '1.50',
  unit: 'unit',
  frequency: 2,
  times: ['19:30', '08:00'],
  start: '2030-01-01',
  end: '2030-01-02',
  meal: 'After meals',
  supplied: 4,
  quantity: 1,
}
const generate = (override, zone = DEFAULT_ZONE) => plan({ ...fields, ...override }, zone, 0)
test('inclusive Nepal dates, fractional offset, sorted instants and unchanged dose', () => {
  const { instants, details } = generate()
  assert.deepEqual(
    instants.map((ms) => new Date(ms).toISOString()),
    [
      '2030-01-01T02:15:00.000Z',
      '2030-01-01T13:45:00.000Z',
      '2030-01-02T02:15:00.000Z',
      '2030-01-02T13:45:00.000Z',
    ],
  )
  assert.equal(details.dosage, '1.50')
  assert.equal(plan(fields, 'UTC', Date.parse('2030-01-01T08:00Z')).instants.length, 3)
  assert.equal(stateOf(details, '2030-01-03'), 'Completed')
})
test('reject invalid or partial inputs', () => {
  for (const override of [
    { medicine: ' ' },
    { unit: '' },
    { frequency: 0 },
    { dosage: -2 },
    { quantity: 0 },
    { supplied: 'abc' },
    { meal: '' },
    { start: '2030-02-30' },
    { end: '2029-12-31' },
    { end: '2030-08-01' },
    { times: ['09:00', '09:00'] },
    { times: ['20:00'] },
    { image: 'http://example.org' },
    { times: ['24:00', '12:00'] },
  ])
    assert.throws(() => generate(override))
  assert.throws(() => generate({}, 'invalid'))
  assert.throws(
    () => generate({ start: '2030-03-10', end: '2030-03-10', times: ['02:30', '08:00'] }, 'America/New_York'),
    /Ambiguous/,
  )
})
test('only untouched future occurrences can be replaced or removed', () => {
  const rows = [
    'scheduled',
    'taken',
    'skipped',
    'pending_confirmation',
    'snoozed',
    'unconfirmed',
    'scheduled',
    'scheduled',
  ].map((status, i) => ({ id: occurrenceId('a', i), status, scheduledAt: { toMillis: () => i } }))
  assert.deepEqual(changes('a', rows, [1, 2, 3, 4, 5, 6, 8], 0), { remove: ['a_7'], write: [6, 8] })
  assert.deepEqual(changes('a', rows, [], 0), { remove: ['a_6', 'a_7'], write: [] })
})
