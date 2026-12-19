import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { initializeApp, deleteApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { execute, Forbidden } from '../server/clinical.js'
import { runRefills } from '../server/inventory.js'
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080'
const app = initializeApp({ projectId: 'demo-medi' })
const db = getFirestore(app)
try {
  const [p, a, f, id] = Array.from({ length: 4 }, () => randomUUID())
  for (const [uid, role] of [
    [p, 'patient'],
    [a, 'pharmacist'],
    [f, 'family'],
  ])
    await db.doc('users/' + uid).set({ role })
  async function approve(member) {
    const code = await execute(db, p, 'code', {})
    const { id: connectionId } = await execute(db, member, 'request', code)
    await execute(db, p, 'respond', { connectionId, status: 'approved', monitoring: true })
    return connectionId
  }
  const connectionId = await approve(a)
  await approve(f)
  const form = {
    timeZone: 'Asia/Kathmandu',
    medicine: 'Inventory fixture',
    dosage: '1',
    unit: 'mg',
    stockUnit: 'mL',
    quantity: '0.1',
    supplied: '0.3',
    frequency: 1,
    times: ['08:00'],
    start: '2090-01-01',
    end: '2090-01-04',
    meal: 'After meals',
  }
  await execute(db, a, 'create', { connectionId, id, form })
  const ref = db.doc('supplies/' + id)
  const stock = async () => (await ref.get()).data()
  const rx = db.doc('prescriptions/' + id)
  const inv = (uid, type, revision, extra = {}) =>
    execute(db, uid, 'inventory', { type, id, revision, version: 1, reason: 'Test', ...extra })
  assert.equal((await stock()).remaining, '0.3')
  await assert.rejects(inv(f, 'history', 1), Forbidden)
  const dose = (await db.collection('medicationOccurrences').where('prescriptionId', '==', id).get()).docs[0]
  const respond = (event) => execute(db, p, 'dose', { occurrenceId: dose.id, event, revision: 0, minutes: 5 })
  await dose.ref.update({ status: 'pending_confirmation' })
  await assert.rejects(respond('taken'))
  await dose.ref.update({ scheduledAt: new Date(Date.now() - 1000) })
  const race = async (fn) =>
    assert.equal((await Promise.allSettled([fn(), fn()])).filter((x) => x.status === 'fulfilled').length, 1)
  await race(() => respond('taken'))
  assert.equal((await stock()).remaining, '0.2')
  await race(() => inv(a, 'refill', 2, { amount: '0.15' }))
  assert.equal((await stock()).remaining, '0.35')
  await inv(p, 'reversal', 3, { entry: 'dose-' + dose.id })
  assert.equal((await stock()).remaining, '0.45')
  await assert.rejects(inv(p, 'reversal', 4, { entry: 'dose-' + dose.id }))
  await inv(p, 'manual_correction', 4, { amount: '1' })
  await assert.rejects(inv(p,'reversal',5,{entry:'entry-3'}))
  await inv(a, 'adjustment', 5, { amount: '-0.9' })
  await inv(p, 'threshold', 6, { hours: 24 })
  assert.equal((await stock()).remaining, '0.1')
  assert.equal((await inv(a, 'history', 7)).rows.length, 6)
  const checkAt = new Date(Date.now() - 100)
  await ref.update({ checkAt })
  await rx.update({ 'stock.checkAt': checkAt, instants: [Date.now() + 600000, Date.now() + 700000] })
  await runRefills(db)
  await runRefills(db)
  const alerts = await db.collection('notifications').where('prescriptionId', '==', id).get()
  assert.deepEqual(
    alerts.docs
      .filter((d) => d.get('action') === 'supply')
      .map((d) => d.get('recipientId'))
      .sort(),
    [p, f].sort(),
  )
  await execute(db, a, 'edit', { connectionId, id, version: 1, form: { ...form, quantity: '0.3' } })
  assert.equal((await stock()).remaining, '0.1')
  await execute(db, a, 'discontinue', { connectionId, id, version: 2 })
  assert.equal((await stock()).checkAt, null)
  assert.equal((await stock()).status, 'stopped')
  await execute(db, p, 'respond', { connectionId, status: 'revoked' })
  await assert.rejects(inv(a, 'history', 9), Forbidden)
  console.log('PASS inventory concurrency, permissions, corrections, refill alerts, revision and retirement')
} finally {
  await deleteApp(app)
}
