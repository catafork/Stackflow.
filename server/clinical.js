import { inventory, stageStock } from './inventory.js'
import { invitation, invitationActions, limitAttempts, digest, connectionId } from './invitations.js'
import { enqueue, stopJob, savePolicy } from './orchestration.js'
import { randomBytes } from 'node:crypto'
import { record } from './events.js'
import { patientAction } from './patient.js'
import { familyAction, enableMonitoring, notifyCircle } from './family.js'
import { Timestamp, FieldValue } from 'firebase-admin/firestore'
import { check, zoneOf, plan, changes, occurrenceId } from '../src/utils/medicationScheduler.js'

export class Forbidden extends Error {}
function requireAccess(ok) {
  if (!ok) throw new Forbidden()
}
const stamp = () => FieldValue.serverTimestamp()
const validId = (id) => typeof id === 'string' && /^[a-zA-Z0-9-]{12,80}$/.test(id)
const nameOf = (user, uid) => user.displayName?.trim() || uid
const newCode = () => randomBytes(8).toString('hex').toUpperCase()

export async function execute(db, uid, action, data) {
  if (['reviewInvite', 'redeemInvite', 'request', 'issueInvite', 'code'].includes(action))
    await limitAttempts(
      db,
      uid,
      ['issueInvite', 'code'].includes(action) ? 'issue' : action === 'request' ? 'legacy' : action,
    )
  const result = await db.runTransaction(async (tx) => {
    const ref = (collection, id) => db.collection(collection).doc(id)
    const read = async (collection, id) => (await tx.get(ref(collection, id))).data()
    const profile = await tx.get(ref('users', uid))
    const user = profile.data()
    const now = profile.readTime.toMillis()
    if (action === 'inventory') return inventory({ tx, db, user, uid, now, data, requireAccess })
    if (invitationActions.includes(action))
      return invitation({
        tx,
        db,
        uid,
        user,
        now,
        action,
        data,
        requireAccess,
        save: (args) => writePrescription({ tx, db, ref, now, action: 'create', ...args }),
      })
    if (action === 'reminderPolicy') {
      requireAccess(user?.role === 'patient')
      return savePolicy(tx, db, uid, data.policy)
    }
    if (action === 'enroll') {
      requireAccess(!user)
      check(['patient', 'family', 'pharmacist'].includes(data.role), 'Select your role.')
      check(
        typeof data.name === 'string' && data.name.trim() && data.name.length <= 80,
        'Enter a valid full name.',
      )
      const target = ref('enrollmentRequests', uid)
      if (!(await tx.get(target)).exists)
        tx.create(target, { requestedRole: data.role, displayName: data.name.trim(), createdAt: stamp() })
      return {}
    }
    if (['dose', 'help', 'cancelHelp'].includes(action)) {
      requireAccess(user?.role === 'patient')
      return patientAction({ tx, db, user, uid, action, data, now, requireAccess })
    }
    if (action === 'code') {
      requireAccess(user?.role === 'patient')
      const timeZone = zoneOf(data.timeZone)
      if (timeZone !== user.timeZone) {
        const links = await tx.get(db.collection('connections').where('patientId', '==', uid))
        for (const item of links.docs) {
          if (item.get('status') === 'approved') tx.update(item.ref, { timeZone })
        }
      }
      const code = newCode()
      if (user.connectionCode) tx.delete(ref('connectionCodes', user.connectionCode))
      if (user.connectionCodeHash) tx.delete(ref('connectionCodes', user.connectionCodeHash))
      tx.create(ref('connectionCodes', digest(code)), {
        patientId: uid,
        expiresAt: Timestamp.fromMillis(now + 900000),
      })
      tx.update(ref('users', uid), {
        connectionCodeHash: digest(code),
        connectionCode: FieldValue.delete(),
        codeExpiresAt: Timestamp.fromMillis(now + 900000),
        timeZone,
      })
      return { code, hash: digest(code) }
    }
    if (action === 'request') {
      requireAccess(['pharmacist', 'family'].includes(user?.role))
      check(
        typeof data.code === 'string' && /^[0-9A-F]{16}$/.test(data.code),
        'Enter the 16-character connection code.',
      )
      const hash = digest(data.code)
      const current = await read('connectionCodes', hash)
      const invite = current || (await read('connectionCodes', data.code))
      check(invite && invite.expiresAt.toMillis() > now, 'Code is invalid, used or expired.')
      const patientId = invite.patientId
      const patient = await read('users', patientId)
      requireAccess(
        patient?.role === 'patient' &&
          (current ? patient.connectionCodeHash === hash : patient.connectionCode === data.code),
      )
      const id = connectionId(uid, patientId)
      const existing = await read('connections', id)
      check(!['approved', 'pending'].includes(existing?.status), 'Already connected or awaiting approval.')
      const relationship = user.role === 'family' ? (data.relationship ?? '') : ''
      check(
        typeof relationship === 'string' && relationship.length <= 50,
        'Use a relationship up to 50 characters.',
      )
      record(tx, db, uid, patientId, 'connection.requested', id)
      tx.delete(ref('connectionCodes', current ? hash : data.code))
      tx.update(ref('users', patientId), {
        connectionCode: FieldValue.delete(),
        connectionCodeHash: FieldValue.delete(),
      })
      tx.set(ref('connections', id), {
        patientId,
        [user.role + 'Id']: uid,
        [user.role + 'Name']: nameOf(user, uid),
        relationship: relationship.trim(),
        status: 'pending',
        createdAt: stamp(),
        updatedAt: stamp(),
      })
      return { id }
    }
    requireAccess(typeof data.connectionId === 'string' && /^[a-f0-9]{4,1400}$/.test(data.connectionId))
    const link = await read('connections', data.connectionId)
    requireAccess(link)
    if (
      ['sharing', 'disconnect', 'markRead', 'acknowledge', 'resolve', 'release'].includes(action) ||
      (action === 'respond' && link.familyId && data.status === 'revoked')
    ) {
      return familyAction({ tx, db, user, uid, action, link, data, requireAccess })
    }
    if (action === 'respond') {
      requireAccess(user?.role === 'patient' && link.patientId === uid)
      check(
        (link.status === 'pending' && ['approved', 'rejected'].includes(data.status)) ||
          (link.status === 'approved' && data.status === 'revoked'),
        'This request has already changed.',
      )
      const grantId = newCode()
      const monitoring = !!link.familyId && data.status === 'approved' && data.monitoring === true
      const eventId = record(tx, db, uid, uid, 'connection.' + data.status, data.connectionId)
      if (monitoring) enableMonitoring(tx, db, data.connectionId, link, grantId, eventId)
      tx.update(ref('connections', data.connectionId), {
        monitoring,
        status: data.status,
        grantId: data.status === 'approved' ? grantId : FieldValue.delete(),
        updatedAt: stamp(),
        patientName: data.status === 'approved' ? nameOf(user, uid) : FieldValue.delete(),
        timeZone: data.status === 'approved' ? zoneOf(user.timeZone) : FieldValue.delete(),
      })
      return {}
    }
    requireAccess(user?.role === 'pharmacist' && link.pharmacistId === uid && link.status === 'approved')
    const patient = await read('users', link.patientId)
    requireAccess(patient?.role === 'patient')
    return writePrescription({ tx, db, ref, now, action, uid, user, patient, link, data })
  })
  check(!result?.expired, 'Invitation expired. Ask for a new one.')
  return result
}

async function writePrescription({ tx, db, ref, now, action, uid, user, patient, link, data }) {
  check(
    ['create', 'edit', 'discontinue'].includes(action) && validId(data.id),
    'Invalid prescription request.',
  )
  const target = ref('prescriptions', data.id)
  const prior = (await tx.get(target)).data()
  if (action === 'create') {
    check(!prior, 'This prescription ID is already saved. Refresh to check it.')
  } else {
    requireAccess(
      prior &&
        prior.connectionId === data.connectionId &&
        prior.patientId === link.patientId &&
        prior.pharmacistId === uid,
    )
    check(
      !prior.discontinued && data.version === prior.version,
      'Prescription changed. Reopen it before editing.',
    )
  }
  const discontinued = action === 'discontinue'
  const zone = prior?.timeZone ?? zoneOf(patient.timeZone)
  if (!discontinued)
    check(data.form?.timeZone === zone, 'Patient time zone changed. Refresh and review the schedule.')
  const { details, instants } = discontinued ? { details: {}, instants: [] } : plan(data.form, zone, now)
  const version = (prior?.version ?? 0) + 1
  const owners = { pharmacistId: uid, patientId: link.patientId, connectionId: data.connectionId }
  const rx = {
    ...prior,
    ...details,
    ...owners,
    pharmacistName: nameOf(user, uid),
    version,
    discontinued,
    instants,
    createdAt: prior?.createdAt ?? stamp(),
    updatedAt: stamp(),
  }
  const occurrence = (id) => ref('medicationOccurrences', id)
  const all = [...new Set([...(prior?.instants ?? []), ...instants])]
  const docs = all.length ? await tx.getAll(...all.map((ms) => occurrence(occurrenceId(data.id, ms)))) : []
  const existing = new Map(docs.filter((s) => s.exists).map((s) => [s.id, { ...s.data(), id: s.id }]))
  const { remove, write } = changes(data.id, existing.values(), instants, now)
  const outstanding = discontinued
    ? (
        await tx.get(
          db
            .collection('medicationOccurrences')
            .where('prescriptionId', '==', data.id)
            .where('status', 'in', ['scheduled', 'pending_confirmation', 'snoozed']),
        )
      ).docs
    : []
  const cases = discontinued
    ? (
        await tx.get(
          db
            .collection('assistanceRequests')
            .where('prescriptionId', '==', data.id)
            .where('status', 'in', ['active', 'acknowledged']),
        )
      ).docs
    : []
  if (prior && !discontinued)
    check(
      (prior.stockUnit || 'units') === rx.stockUnit && Number(prior.supplied) === Number(rx.supplied),
      'Keep initial supply and unit unchanged. Record stock changes separately.',
    )
  delete rx.stock
  const commitStock = await stageStock({
    tx,
    db,
    uid,
    now,
    id: data.id,
    rx,
    type: prior ? 'schedule' : 'initial_supply',
  })
  const activity = await notifyCircle(tx, db, link.patientId, {
    actorId: uid,
    type: 'prescription.' + { create: 'created', edit: 'updated', discontinue: 'discontinued' }[action],
    action: 'prescription',
    change: action,
    medicine: rx.medicine,
    prescriptionId: data.id,
  })
  for (const doc of outstanding)
    if (!remove.includes(doc.id) && doc.get('responseAt') == null) tx.update(doc.ref, stopJob())
  for (const doc of cases) {
    record(tx, db, uid, link.patientId, 'escalation.cancelled', doc.id)
    tx.update(doc.ref, { status: 'cancelled', cancelledAt: stamp(), revision: FieldValue.increment(1) })
  }
  for (const id of remove) tx.delete(occurrence(id))
  for (const ms of write) {
    const id = occurrenceId(data.id, ms)
    tx.set(occurrence(id), {
      ...owners,
      id,
      prescriptionId: data.id,
      version,
      scheduledAt: Timestamp.fromMillis(ms),
      status: 'scheduled',
      ...enqueue(ms),
      responseAt: null,
      createdAt: existing.get(id)?.createdAt ?? stamp(),
      updatedAt: stamp(),
    })
  }
  const eventId = data.id + '-' + version
  tx.set(target, { ...rx, stock: commitStock() })
  tx.create(ref('prescriptionHistory', eventId), { ...rx, prescriptionId: data.id, action })
  tx.create(ref('notifications', eventId), {
    ...owners,
    recipientId: link.patientId,
    eventId: activity,
    deduplicationId: eventId,
    category: 'prescription',
    prescriptionId: data.id,
    version,
    action,
    medicine: rx.medicine,
    createdAt: stamp(),
    readAt: null,
  })
  return { id: data.id, version }
}
