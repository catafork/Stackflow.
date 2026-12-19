import { Timestamp, FieldValue } from 'firebase-admin/firestore'
import { createHash } from 'node:crypto'
import { defaults, timeline, nextStep, minutes, move } from '../src/utils/reminderPolicy.js'
import { check } from '../src/utils/medicationScheduler.js'
import { finalStatus } from '../src/utils/medicationStatus.js'
import { caregivers, notify } from './family.js'
import { record } from './events.js'

const stamp = () => FieldValue.serverTimestamp()
const at = (ms) => Timestamp.fromMillis(ms)
const clear = () => FieldValue.delete()
const key = (...parts) => createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 20)
export const enqueue = (ms) => ({
  nextJobAt: at(ms),
  jobState: 'queued',
  deliveryState: 'queued',
  jobFailures: 0,
})
export const stopJob = () => ({
  nextJobAt: clear(),
  jobState: 'cancelled',
  deliveryState: 'cancelled',
  presentation: clear(),
  pendingEscalation: clear(),
})

export async function savePolicy(tx, db, uid, p) {
  check(p && typeof p === 'object', 'Invalid reminder settings.')
  for (const [name, min, max] of [
    ['delay', 0, 30],
    ['interval', 1, 60],
    ['attempts', 0, 5],
    ['threshold', 2, 240],
  ]) {
    check(Number.isInteger(p[name]) && p[name] >= min && p[name] <= max, 'Check reminder timing limits.')
  }
  check(p.interval * p.attempts < p.threshold, 'The alert delay must exceed the last follow-up time.')
  check(
    typeof p.inbox === 'boolean' &&
      typeof p.snooze === 'boolean' &&
      Array.isArray(p.grants) &&
      p.grants.length <= 30,
    'Check reminder options.',
  )
  const links = await caregivers(tx, db, uid)
  check(
    p.grants.every((g) => typeof g === 'string' && links.some((l) => l.monitoring && l.grantId === g)),
    'Select only current monitoring caregivers.',
  )
  const { delay, interval, attempts, threshold, inbox, snooze, grants } = p
  tx.update(db.doc('users/' + uid), {
    reminderPolicy: { delay, interval, attempts, threshold, inbox, snooze, grants: [...new Set(grants)] },
  })
  return {}
}

// A delivery is submission to a Firestore inbox only. No push or human receipt is inferred.
function dispatch(tx, db, id, notice, link) {
  const state = move('delivery', 'queued', 'processing')
  const deliveryState = move('delivery', state, 'submitted')
  const data = { ...notice, channel: 'inApp', deliveryState, submittedAt: stamp() }
  if (link) return notify(tx, db, link, data, id)
  tx.create(db.doc('notifications/' + id), { ...data, deduplicationId: id, createdAt: stamp(), readAt: null })
  return id
}

export function clockFor(row, policy) {
  const start =
    row.nextReminderAt?.toMillis() ??
    row.scheduledAt.toMillis() + (row.status === 'scheduled' ? policy.delay * minutes : 0)
  return row.reminderClock ?? timeline(start, policy)
}

// All reads, event creation, inbox submissions and the next wake-up commit together.
// Both the foreground fallback and the queue consumer use this function.
export async function advance({ db, tx, ref, dose, rx, version, patient, now, foreground = false }) {
  const none = { claimed: false }
  if (
    finalStatus(dose) ||
    dose.responseAt ||
    rx?.discontinued ||
    !rx ||
    !version ||
    rx.patientId !== dose.patientId ||
    patient?.role !== 'patient' ||
    version.patientId !== dose.patientId ||
    rx.pharmacistId !== dose.pharmacistId
  ) {
    if (dose.nextJobAt) tx.update(ref, stopJob())
    return none
  }
  const policy = patient.reminderPolicy ?? defaults
  const clock = clockFor(dose, policy)
  const rev = dose.responseVersion ?? 0
  const initial = dose.status !== 'pending_confirmation'
  const attempts = dose.followUps ?? 0
  const eventKey = (kind) => key(ref.id, dose.version, rev, kind)
  const patientId = dose.patientId
  const medicine = version.medicine
  if (now >= clock.deadline) {
    const links = policy.grants.length
      ? (await caregivers(tx, db, patientId)).filter((l) => l.monitoring && policy.grants.includes(l.grantId))
      : []
    const profiles = links.length ? await tx.getAll(...links.map((l) => db.doc('users/' + l.familyId))) : []
    const recipients = links.filter((_, i) => profiles[i].get('role') === 'family')
    const eventId = eventKey('expired')
    record(tx, db, 'system', patientId, 'medication.unconfirmed', ref.id, {}, eventId)
    const patch = {
      ...stopJob(),
      jobState: 'completed',
      status: move('medication', dose.status, 'unconfirmed'),
      unconfirmedAt: stamp(),
      responseVersion: rev + 1,
      updatedAt: stamp(),
    }
    if (recipients.length) {
      const id = eventKey('case')
      const notificationIds = recipients.map((link) =>
        dispatch(
          tx,
          db,
          key(id, link.grantId),
          {
            eventId: id,
            action: 'escalation',
            requestId: id,
            occurrenceId: ref.id,
            status: 'unconfirmed',
            medicine,
          },
          link,
        ),
      )
      record(tx, db, 'system', patientId, 'escalation.active', id, {}, id)
      tx.create(db.doc('assistanceRequests/' + id), {
        kind: 'escalation',
        patientId,
        occurrenceId: ref.id,
        prescriptionId: dose.prescriptionId,
        version: dose.version,
        medicine,
        scheduledAt: dose.scheduledAt,
        unresolvedAt: at(clock.deadline),
        followUps: attempts,
        notificationIds,
        message: 'The scheduled medication reminder has not yet been confirmed.',
        createdAt: stamp(),
        revision: 0,
        status: move('escalation', 'pending', 'active'),
      })
      patch.escalationId = id
    }
    tx.update(ref, patch)
    return none
  }
  const due = initial
    ? clock.start
    : dose.reminderClock && dose.nextJobAt
      ? dose.nextJobAt.toMillis()
      : nextStep(clock, attempts)
  if (now < due) {
    if (foreground && dose.presentation) {
      tx.update(ref, { presentation: clear(), presentedClaimAt: stamp() })
      return { claimed: true, revision: rev, attempt: attempts }
    }
    if (!dose.nextJobAt || dose.nextJobAt.toMillis() !== due)
      tx.update(ref, { ...enqueue(due), reminderClock: clock })
    return none
  }
  const count = initial ? 0 : attempts + 1
  const eventId = eventKey(initial ? 'initial' : 'followup-' + count)
  const type = initial ? 'medication.reminded' : 'medication.followUp'
  record(tx, db, 'system', patientId, type, ref.id, { attempt: count }, eventId)
  if (policy.inbox)
    dispatch(tx, db, eventId, {
      patientId,
      recipientId: patientId,
      eventId,
      occurrenceId: ref.id,
      action: initial ? 'reminder' : 'followUp',
      medicine,
    })
  // Space delayed reminders from actual processing. Do not replay a burst of stale attempts.
  const next = count >= clock.max ? clock.deadline : Math.min(clock.deadline, now + clock.interval)
  const revision = initial ? rev + 1 : rev
  tx.update(ref, {
    ...enqueue(next),
    deliveryState: policy.inbox ? 'submitted' : 'cancelled',
    reminderClock: clock,
    pendingEscalation: 'pending',
    followUps: count,
    status: initial ? move('medication', dose.status, 'pending_confirmation') : dose.status,
    ...(initial ? { remindedAt: stamp() } : { lastFollowUpAt: stamp() }),
    responseVersion: revision,
    updatedAt: stamp(),
    presentation: foreground ? clear() : eventId,
    ...(foreground ? { presentedClaimAt: stamp() } : {}),
  })
  return { claimed: foreground, revision, attempt: count }
}

export async function processJob(db, ref) {
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref)
    const dose = snap.data()
    const now = snap.readTime.toMillis()
    if (!dose?.nextJobAt || dose.nextJobAt.toMillis() > now) return
    const [current, patient, history] = await tx.getAll(
      db.doc('prescriptions/' + dose.prescriptionId),
      db.doc('users/' + dose.patientId),
      db.doc('prescriptionHistory/' + dose.prescriptionId + '-' + dose.version),
    )
    const rx = current.data()
    return advance({
      db,
      tx,
      ref,
      dose,
      rx,
      patient: patient.data(),
      version: rx?.version === dose.version ? rx : history.data(),
      now,
    })
  })
}

export async function runDue(db, limit = 32) {
  const queue = db.collection('medicationOccurrences')
  const now = (await db.doc('workerState/clock').get()).readTime
  const batch = await queue
    .where('nextJobAt', '<=', now)
    .orderBy('nextJobAt')
    .limit(Math.min(limit, 100))
    .get()
  let failed = 0
  for (const doc of batch.docs) {
    try {
      await processJob(db, doc.ref)
    } catch (error) {
      failed++
      console.error('Reminder transaction failed', error.code || error.name)
      await db.runTransaction(async (tx) => {
        const current = await tx.get(doc.ref)
        if (!current.exists || !current.updateTime.isEqual(doc.updateTime)) return
        const count = (current.get('jobFailures') || 0) + 1
        tx.update(doc.ref, {
          jobState: 'failed',
          deliveryState: 'failed',
          jobFailures: count,
          failedAt: stamp(),
          nextJobAt: at(current.readTime.toMillis() + Math.min(300000, 1000 * 2 ** Math.min(count, 9))),
        })
      })
    }
  }
  return { scanned: batch.size, failed }
}

// Explicit, paged one-time upgrade for records predating embedded jobs.
export async function backfill(db) {
  const cursor = db.doc('workerState/backfill')
  const state = await cursor.get()
  let query = db.collection('medicationOccurrences').orderBy('__name__').limit(100)
  if (state.get('last')) query = query.startAfter(state.get('last'))
  const page = await query.get()
  const batch = db.batch()
  for (const doc of page.docs) {
    const row = doc.data()
    if (!row.jobState && !finalStatus(row) && !row.responseAt)
      batch.update(doc.ref, enqueue((row.nextReminderAt ?? row.scheduledAt).toMillis()), {
        lastUpdateTime: doc.updateTime,
      })
  }
  batch.set(cursor, { last: page.docs.at(-1)?.id ?? state.get('last') ?? null, done: page.size < 100 })
  await batch.commit()
  return page.size
}
