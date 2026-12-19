import { randomUUID } from 'node:crypto'
import { prepareReminderPush } from '../server/push.js'
import assert from 'node:assert/strict'
import { initializeApp, deleteApp } from 'firebase-admin/app'
import { getFirestore, Timestamp } from 'firebase-admin/firestore'
import { execute, Forbidden } from '../server/clinical.js'
import { processJob, runDue, backfill } from '../server/orchestration.js'
import { move, defaults } from '../src/utils/reminderPolicy.js'
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080'
const app = initializeApp({ projectId: 'demo-medi-reminders' })
const db = getFirestore()
const [p, a, f, g, h] = Array.from({ length: 5 }, () => randomUUID())
const call = (uid, action, data) => execute(db, uid, action, data)
const read = async (ref) => (await ref.get()).data()
const past = (minutes) => Timestamp.fromMillis(Date.now() - minutes * 60000)
async function connect(uid) {
  const { id } = await call(uid, 'request', await call(p, 'code', { timeZone: 'Asia/Kathmandu' }))
  await call(p, 'respond', { connectionId: id, status: 'approved', monitoring: true })
  return { connectionId: id, grantId: (await read(db.doc('connections/' + id))).grantId }
}
try {
  for (const [uid, role] of [
    [p, 'patient'],
    [a, 'pharmacist'],
    [f, 'family'],
    [g, 'family'],
    [h, 'family'],
  ])
    await db.doc('users/' + uid).set({ role })
  const pharmacy = await connect(a),
    first = await connect(f),
    second = await connect(g),
    revoked = await connect(h)
  const policy = {
    ...defaults,
    interval: 1,
    attempts: 1,
    threshold: 3,
    grants: [first.grantId, second.grantId, revoked.grantId],
  }
  await assert.rejects(call(f, 'reminderPolicy', { policy }), Forbidden)
  await assert.rejects(call(p, 'reminderPolicy', { policy: { ...policy, attempts: 5 } }))
  await call(p, 'reminderPolicy', { policy })
  await call(p, 'respond', { ...revoked, status: 'revoked' })
  const id = randomUUID()
  const form = {
    medicine: 'Fictional reminder',
    timeZone: 'Asia/Kathmandu',
    dosage: '1',
    unit: 'unit',
    frequency: 1,
    times: ['08:00'],
    start: '2090-01-01',
    end: '2090-01-06',
    meal: 'After meals',
    quantity: 1,
    supplied: 6,
  }
  await call(a, 'create', { id, ...pharmacy, form })
  const query = db.collection('medicationOccurrences').where('prescriptionId', '==', id)
  const refs = (await query.get()).docs.map((d) => d.ref)
  const [ref, confirm, delayed, snooze, future, unshared] = refs
  assert.equal((await read(ref)).jobState, 'queued')
  const dose = (r, event, revision, more = {}) =>
    call(p, 'dose', { event, occurrenceId: r.id, revision, ...more })
  const due = (r) => r.update({ scheduledAt: past(0.1), nextJobAt: past(0.1) })
  await due(ref)
  await Promise.all([processJob(db, ref), processJob(db, ref)])
  const initial = await read(ref)
  assert.equal(initial.status, 'pending_confirmation')
  assert.ok(initial.presentation)
  assert.equal((await prepareReminderPush(db, initial.presentation)).recipientId, p)
  const claims = await Promise.all([dose(ref, 'present', 1), dose(ref, 'present', 1)])
  assert.equal(claims.filter((r) => r.claimed).length, 1)
  assert.equal(claims.find((r) => r.claimed).attempt, 0)
  assert.equal(await prepareReminderPush(db, initial.presentation), null)
  await ref.update({ nextJobAt: past(0.01) })
  await Promise.all([processJob(db, ref), processJob(db, ref)])
  assert.equal((await read(ref)).followUps, 1)
  await ref.update({ 'reminderClock.deadline': past(0.1).toMillis(), nextJobAt: past(0.1) })
  await Promise.allSettled([processJob(db, ref), dose(ref, 'taken', 1), processJob(db, ref)])
  const result = await read(ref)
  assert.equal(result.status, 'unconfirmed')
  assert.equal(result.responseAt, null)
  assert.ok(result.scheduledAt.isEqual(initial.scheduledAt))
  const target = db.doc('assistanceRequests/' + result.escalationId)
  const active = await read(target)
  assert.equal(active.status, 'active')
  assert.equal(active.notificationIds.length, 2)
  assert.ok(await prepareReminderPush(db, active.notificationIds[0]))
  const notices = await db.collection('notifications').where('occurrenceId', '==', ref.id).get()
  assert.equal(notices.size, 4)
  for (const n of notices.docs) {
    assert.notEqual(n.get('recipientId'), h)
    assert.equal(n.get('deliveryState'), 'submitted')
    assert.equal(n.get('deliveredAt'), undefined)
  }
  const coord = (uid, action, revision, notes = 'Checking in') =>
    call(uid, action, { ...(uid === f ? first : second), id: target.id, revision, notes })
  const race = await Promise.allSettled([coord(f, 'acknowledge', 0), coord(g, 'acknowledge', 0)])
  assert.equal(race.filter((x) => x.status === 'fulfilled').length, 1)
  const handler = (await read(target)).handlerId
  const other = handler === f ? g : f
  await assert.rejects(coord(other, 'resolve', 1))
  await coord(handler, 'release', 1)
  await coord(other, 'acknowledge', 2)
  await coord(other, 'resolve', 3, 'Called patient')
  assert.equal((await read(target)).status, 'resolved')
  assert.equal(await prepareReminderPush(db, active.notificationIds[0]), null)
  assert.equal((await read(ref)).status, 'unconfirmed')
  await assert.rejects(call(f, 'dose', { occurrenceId: ref.id, event: 'taken', revision: 2 }), Forbidden)
  // Force a transaction rollback with a malformed imported status, then repair the fixture.
  const damaged = db.collection('medicationOccurrences').doc()
  await damaged.set({
    ...initial,
    id: damaged.id,
    status: 'invalid',
    nextJobAt: past(1),
    reminderClock: { ...initial.reminderClock, deadline: past(1).toMillis() },
  })
  const failures = await runDue(db)
  assert.ok(failures.failed >= 1)
  const saved = await read(damaged)
  assert.equal(saved.jobState, 'failed')
  assert.equal(saved.jobFailures, 1)
  assert.ok(saved.nextJobAt.toMillis() > saved.failedAt.toMillis())
  await damaged.update({
    status: 'scheduled',
    scheduledAt: past(0.1),
    nextJobAt: past(0.1),
    reminderClock: null,
  })
  await runDue(db)
  assert.equal((await read(damaged)).status, 'pending_confirmation')
  const legacy = db.collection('medicationOccurrences').doc()
  await legacy.set({
    patientId: p,
    prescriptionId: id,
    pharmacistId: a,
    version: 1,
    status: 'scheduled',
    scheduledAt: past(0.1),
    responseAt: null,
  })
  await db.doc('workerState/backfill').delete()
  while ((await backfill(db)) === 100) continue
  assert.equal((await read(legacy)).jobState, 'queued')
  await processJob(db, legacy)
  assert.equal((await read(legacy)).status, 'pending_confirmation')
  await due(confirm)
  await processJob(db, confirm)
  await dose(confirm, 'taken', 1)
  await processJob(db, confirm)
  assert.equal((await read(confirm)).nextJobAt, undefined)
  await delayed.update({ scheduledAt: past(10), nextJobAt: past(10) })
  await runDue(db)
  assert.equal((await read(delayed)).status, 'unconfirmed')
  assert.equal((await read(delayed)).followUps, undefined)
  await due(snooze)
  await processJob(db, snooze)
  await dose(snooze, 'snoozed', 1, { minutes: 5 })
  await processJob(db, snooze)
  assert.equal((await read(snooze)).status, 'snoozed')
  await call(p, 'reminderPolicy', { policy: defaults })
  await unshared.update({ scheduledAt: past(80), nextJobAt: past(80) })
  await processJob(db, unshared)
  assert.equal((await read(unshared)).escalationId, undefined)
  await call(a, 'discontinue', { id, ...pharmacy, version: 1 })
  assert.equal((await read(snooze)).jobState, 'cancelled')
  assert.equal((await read(confirm)).status, 'taken')
  assert.equal((await read(target)).status, 'resolved')
  assert.equal(
    (await read(db.doc('assistanceRequests/' + (await read(delayed)).escalationId))).status,
    'cancelled',
  )
  assert.equal((await future.get()).exists, false)
  assert.throws(() => move('delivery', 'submitted', 'processing'))
  console.log(
    'PASS worker races, display claim, follow-up, late expiry, consent, ownership, resolution, snooze and cancellation',
  )
} finally {
  await deleteApp(app)
}
