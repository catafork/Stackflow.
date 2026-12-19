import { move } from '../src/utils/reminderPolicy.js'
import { FieldValue } from 'firebase-admin/firestore'
import { record } from './events.js'
import { check } from '../src/utils/medicationScheduler.js'

const stamp = () => FieldValue.serverTimestamp()
const remove = () => FieldValue.delete()
const directory = (db, patientId) => db.collection('users').doc(patientId).collection('careCircle')

export function notify(tx, db, link, event, noticeId) {
  const notice = noticeId
    ? db.collection('notifications').doc(noticeId)
    : db.collection('notifications').doc()
  tx.create(notice, {
    ...event,
    category: event.action,
    deduplicationId: event.eventId + '-' + link.grantId,
    patientId: link.patientId,
    recipientId: link.familyId,
    connectionId: link.id,
    grantId: link.grantId,
    createdAt: stamp(),
    readAt: null,
  })
  return notice.id
}

export async function caregivers(tx, db, patientId) {
  const links = await tx.get(db.collection('connections').where('patientId', '==', patientId))
  return links.docs
    .filter((d) => d.get('familyId') && d.get('status') === 'approved')
    .map((d) => ({ ...d.data(), id: d.id }))
}

export async function notifyCircle(tx, db, patientId, event) {
  const links = await caregivers(tx, db, patientId)
  const { actorId, type, ...notice } = event
  const eventId = record(tx, db, actorId, patientId, type, event.occurrenceId || event.prescriptionId)
  for (const link of links) if (link.monitoring) notify(tx, db, link, { ...notice, eventId })
  return eventId
}

export function enableMonitoring(tx, db, id, link, grantId, eventId) {
  tx.set(directory(db, link.patientId).doc(link.familyId), {
    name: link.familyName,
    connectionId: id,
    grantId,
  })
  notify(tx, db, { ...link, id, grantId }, { action: 'approved', eventId })
}

export async function familyAction({ tx, db, user, uid, action, link, data, requireAccess }) {
  const id = data.connectionId
  const target = db.collection('connections').doc(id)
  requireAccess(link.familyId && link.status === 'approved')
  const patient = user?.role === 'patient' && uid === link.patientId
  const member = user?.role === 'family' && uid === link.familyId
  if (action === 'sharing') {
    requireAccess(patient)
    const phone = data.phone ?? ''
    check(
      typeof phone === 'string' && (!phone || /^\+?[0-9]{7,15}$/.test(phone)),
      'Enter 7–15 digits, optionally starting with +.',
    )
    if (link.monitoring && (link.phone || '') === phone && !!link.showCircle === (data.showCircle === true))
      return {}
    const eventId = record(tx, db, uid, uid, 'connection.sharingUpdated', id)
    if (!link.monitoring) enableMonitoring(tx, db, id, link, link.grantId, eventId)
    tx.update(target, {
      monitoring: true,
      phone: phone || remove(),
      showCircle: data.showCircle === true,
      updatedAt: stamp(),
    })
    return {}
  }
  if (action === 'disconnect' || action === 'respond') {
    requireAccess(
      action === 'disconnect'
        ? member && data.grantId === link.grantId
        : patient && data.status === 'revoked',
    )
    const requests = await tx.get(
      db.collection('assistanceRequests').where('patientId', '==', link.patientId),
    )
    for (const request of requests.docs) {
      if (request.get('status') === 'acknowledged' && request.get('handlerId') === link.familyId) {
        record(tx, db, uid, link.patientId, 'assistance.released', request.id, {
          previousHandler: link.familyId,
        })
        tx.update(request.ref, {
          revision: FieldValue.increment(1),
          status:
            request.get('kind') === 'escalation' ? move('escalation', 'acknowledged', 'active') : 'pending',
          handlerId: remove(),
          handlerName: remove(),
          acknowledgedAt: remove(),
          reopenedAt: stamp(),
        })
      }
    }
    tx.delete(directory(db, link.patientId).doc(link.familyId))
    record(tx, db, uid, link.patientId, 'connection.revoked', id)
    tx.update(target, {
      status: 'revoked',
      updatedAt: stamp(),
      patientName: remove(),
      phone: remove(),
      showCircle: remove(),
      grantId: remove(),
      timeZone: remove(),
      monitoring: remove(),
    })
    return {}
  }
  requireAccess(member && data.grantId === link.grantId)
  requireAccess(typeof data.id === 'string' && /^[a-zA-Z0-9]{20}$/.test(data.id))
  if (action === 'markRead') {
    const ref = db.collection('notifications').doc(data.id)
    const notice = (await tx.get(ref)).data()
    requireAccess(
      notice?.recipientId === uid && notice.connectionId === id && notice.grantId === link.grantId,
    )
    if (!notice.readAt) tx.update(ref, { readAt: stamp() })
    return {}
  }
  requireAccess(link.monitoring)
  const ref = db.collection('assistanceRequests').doc(data.id)
  const request = (await tx.get(ref)).data()
  requireAccess(request?.patientId === link.patientId)
  const escalation = request.kind === 'escalation'
  if (escalation) check(Number.isInteger(data.revision), 'Refresh the case before responding.')
  if (data.revision !== undefined)
    check(data.revision === (request.revision || 0), 'Case changed. Review the latest activity.')
  if (action === 'acknowledge') {
    check(
      request.status === (escalation ? 'active' : 'pending'),
      'Someone already responded. Check the current request.',
    )
    const note = data.notes ?? ''
    check(typeof note === 'string' && note.length <= 300, 'Use up to 300 characters.')
    record(
      tx,
      db,
      uid,
      link.patientId,
      escalation ? 'escalation.acknowledged' : 'assistance.acknowledged',
      data.id,
    )

    tx.update(ref, {
      revision: FieldValue.increment(1),
      status: escalation ? move('escalation', request.status, 'acknowledged') : 'acknowledged',
      coordinationNote: note.trim(),
      handlerId: uid,
      handlerName: link.familyName,
      acknowledgedAt: stamp(),
    })
  } else {
    requireAccess(
      ['release', 'resolve'].includes(action) &&
        request.status === 'acknowledged' &&
        request.handlerId === uid,
    )
    if (action === 'release') {
      record(tx, db, uid, link.patientId, 'assistance.released', data.id)
      tx.update(ref, {
        status: escalation ? move('escalation', request.status, 'active') : 'pending',
        revision: FieldValue.increment(1),
        handlerId: remove(),
        handlerName: remove(),
        acknowledgedAt: remove(),
        reopenedAt: stamp(),
      })
    } else {
      const notes = data.notes ?? ''
      check(typeof notes === 'string' && notes.length <= 800, 'Use at most 800 characters.')
      if (escalation) check(notes.trim(), 'Record how the check-in ended.')
      record(tx, db, uid, link.patientId, escalation ? 'escalation.resolved' : 'assistance.resolved', data.id)
      tx.update(ref, {
        status: escalation ? move('escalation', request.status, 'resolved') : 'resolved',
        revision: FieldValue.increment(1),
        resolutionNotes: notes.trim(),
        resolvedAt: stamp(),
      })
    }
  }
  return {}
}
