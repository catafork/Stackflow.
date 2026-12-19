import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { initializeApp, deleteApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing'
import { doc, getDocFromServer, setDoc, getDocs, collection, query, where } from 'firebase/firestore'
import { execute, Forbidden } from '../server/clinical.js'

const projectId = 'demo-medi'
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080'
const app = initializeApp({ projectId })
const db = getFirestore(app)
const env = await initializeTestEnvironment({ projectId, firestore: { host: '127.0.0.1', port: 8080 } })
try {
  const key = randomUUID()
  const [p, a, b, c] = ['patient', 'pharmacist', 'other', 'second'].map((prefix) => prefix + key)
  const call = (uid, action, payload) => execute(db, uid, action, payload)
  for (const [uid, role] of [
    [p, 'patient'],
    [a, 'pharmacist'],
    [b, 'pharmacist'],
    [c, 'patient'],
  ])
    await db.doc('users/' + uid).set({ role })
  const client = (uid) => env.authenticatedContext(uid).firestore()
  const pharmacist = client(a)
  const patient = client(p)
  const guest = env.unauthenticatedContext().firestore()
  const { code } = await call(p, 'code', { timeZone: 'Asia/Kathmandu' })
  await assertFails(getDocFromServer(doc(pharmacist, 'connectionCodes', code)))
  const { id: connectionId } = await call(a, 'request', { code })
  await assert.rejects(call(b, 'request', { code }))
  const secondInvite = await call(p, 'code', { timeZone: 'Asia/Kathmandu' })
  const second = await call(b, 'request', secondInvite)
  await call(p, 'respond', { connectionId: second.id, status: 'rejected' })
  const id = randomUUID()
  const form = {
    timeZone: 'Asia/Kathmandu',
    medicine: 'Test only',
    dosage: '1',
    unit: 'unit',
    frequency: 2,
    times: ['08:00', '19:30'],
    start: '2090-01-01',
    end: '2090-01-02',
    meal: 'After meals',
    quantity: 1,
    supplied: 4,
  }
  const data = { id, connectionId, form }
  await assert.rejects(call(b, 'create', { ...data, connectionId: second.id }), Forbidden)
  const response = { connectionId, status: 'approved' }
  await assert.rejects(call(a, 'create', data), Forbidden)
  await assert.rejects(call(a, 'respond', response), Forbidden)
  await assert.rejects(call(c, 'respond', response), Forbidden)
  await assertFails(setDoc(doc(patient, 'users', p), { role: 'pharmacist' }))
  await assertFails(setDoc(doc(pharmacist, 'connections', connectionId), { status: 'approved' }))
  await call(p, 'respond', response)
  await assert.rejects(call(b, 'create', data), Forbidden)
  await assert.rejects(call(a, 'create', { ...data, form: { ...form, frequency: 1 } }))
  await call(a, 'create', data)
  await assert.rejects(call(a, 'create', data))
  const rx = (client) => doc(client, 'prescriptions', id)
  await assertSucceeds(getDocFromServer(doc(patient, 'notifications', id + '-1')))
  await assertFails(getDocFromServer(doc(pharmacist, 'notifications', id + '-1')))
  await assertFails(getDocFromServer(doc(client(c), 'notifications', id + '-1')))
  const scoped = (name, extra = {}) =>
    query(
      collection(pharmacist, name),
      ...Object.entries({ patientId: p, pharmacistId: a, connectionId, ...extra }).map(([k, v]) =>
        where(k, '==', v),
      ),
    )
  const visible = await assertSucceeds(getDocs(scoped('prescriptions')))
  assert.equal(visible.size, 1)
  const secondRx = randomUUID()
  await call(a, 'create', { ...data, id: secondRx, form: { ...form, medicine: 'Second fixture' } })
  assert.equal((await getDocs(scoped('prescriptions'))).size, 2)
  await assert.rejects(call(b, 'edit', { ...data, version: 1 }), Forbidden)
  for (const other of [client(b), client(c), guest]) await assertFails(getDocFromServer(rx(other)))
  await assertFails(setDoc(rx(pharmacist), { medicine: 'changed' }))
  await assertSucceeds(getDocFromServer(rx(patient)))
  const doseQuery = db.collection('medicationOccurrences').where('prescriptionId', '==', id)
  const doses = await doseQuery.get()
  assert.equal(doses.size, 4)
  const kept = doses.docs[0].ref
  await kept.update({ status: 'taken', responseAt: new Date() })
  const old = (await kept.get()).data()
  const edit = { ...data, version: 1, form: { ...form, times: ['10:00', '21:00'] } }
  await call(a, 'edit', edit)
  await assert.rejects(call(a, 'edit', edit))
  assert.equal((await doseQuery.get()).size, 5)
  assert.deepEqual((await kept.get()).data(), old)
  await call(a, 'discontinue', { ...data, version: 2 })
  assert.equal((await doseQuery.get()).size, 1)
  assert.deepEqual((await kept.get()).data(), old)
  assert.equal((await getDocs(scoped('prescriptionHistory', { prescriptionId: id }))).size, 3)
  assert.equal((await db.collection('notifications').where('prescriptionId', '==', id).get()).size, 3)
  await call(p, 'respond', { connectionId, status: 'revoked' })
  await assertFails(getDocFromServer(rx(pharmacist)))
  await assertFails(getDocFromServer(doc(pharmacist, 'medicationOccurrences', kept.id)))
  await assertFails(getDocFromServer(doc(pharmacist, 'prescriptionHistory', id + '-1')))
  await assert.rejects(call(a, 'create', { ...data, id: randomUUID() }), Forbidden)
  await assertSucceeds(getDocFromServer(rx(patient)))
  console.log(
    'PASS: consent, roles, reads, invalid writes, duplicate prevention, edits, confirmations, history, notifications, revocation',
  )
} finally {
  await env.cleanup()
  await deleteApp(app)
}
