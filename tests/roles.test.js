import test from 'node:test'
import assert from 'node:assert/strict'
import { dashboardPath } from '../src/utils/roles.js'

for (const role of ['patient','pharmacist','family']) {
  test(role + ' destination', () => assert.equal(dashboardPath(role), '/' + role))
}
test('unknown roles cannot supply a route', () => {
  for (const role of [null, undefined, 'admin', '../patient', 'constructor', ['patient']]) {
    assert.equal(dashboardPath(role), '/login')
  }
})
