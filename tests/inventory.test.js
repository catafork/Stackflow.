import { test } from 'node:test'
import assert from 'node:assert/strict'
import { units, amountText, forecast } from '../src/utils/inventory.js'
const rx = {
  instants: [100, 200, 300, 400],
  quantity: '0.1',
  stock: { remaining: '0.2', status: 'tracking', hours: 1 },
}
test('exact ledger precision, no projection beyond treatment', () => {
  assert.equal(amountText(units('900000000.00000001') - units('0.00000001')), '900000000')
  assert.equal(units('0.000000001'), null)
  assert.equal(forecast(rx, 101).depletion, 300)
  assert.equal(forecast(rx, 101).firstShort, 400)
  assert.equal(forecast(rx, 201).covers, true)
  assert.equal(forecast(rx, 301).depletion, null)
  assert.equal(forecast(rx, 401).planned, 0)
})
test('partial quantities, threshold boundary and unknown stock', () => {
  const partial = { ...rx.stock, remaining: '0.19' }
  assert.equal(forecast(rx, 101, partial).firstShort, 300)
  assert.equal(forecast(rx, 101, partial).depletion, null)
  assert.equal(forecast(rx, 101, { ...partial, remaining: '0' }).doses, 0)
  assert.equal(forecast(rx, 101, { ...partial, remaining: '-1' }), null)
  assert.equal(forecast({ ...rx, quantity: undefined }, 101), null)
  assert.equal(forecast({ ...rx, instants: [300, 200] }, 101), null)
  assert.equal(forecast(rx, 300 - 3600000).soon, true)
  assert.equal(forecast(rx, 300 - 3600001).soon, false)
})
