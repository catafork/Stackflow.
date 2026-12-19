import { stageStock } from './inventory.js'
import { FieldValue, Timestamp } from 'firebase-admin/firestore'
import { record } from './events.js'
import { caregivers, notify, notifyCircle } from './family.js'
import { check } from '../src/utils/medicationScheduler.js'
import { snoozeOptions } from '../src/utils/medicationStatus.js'

import { advance, clockFor, stopJob, enqueue } from './orchestration.js'
import { defaults, move } from '../src/utils/reminderPolicy.js'
const stamp = () => FieldValue.serverTimestamp()
export async function patientAction({ tx, db, user, uid, action, data, now, requireAccess }) {
  const occurrenceId = data.occurrenceId ?? null
  let dose, ref
  if (occurrenceId !== null || action === 'dose') {
    requireAccess(typeof occurrenceId === 'string' && /^[\w-]{1,120}$/.test(occurrenceId))
    ref = db.collection('medicationOccurrences').doc(occurrenceId)
    dose = (await tx.get(ref)).data()
    requireAccess(dose?.patientId === uid)
  }
  if (action === 'dose') {
    const rx = (await tx.get(db.collection('prescriptions').doc(dose.prescriptionId))).data()
    requireAccess(rx?.patientId === uid)
    check(!rx.discontinued, 'This prescription has been discontinued.')
    const version =
      dose.version === rx.version
        ? rx
        : (
            await tx.get(db.collection('prescriptionHistory').doc(dose.prescriptionId + '-' + dose.version))
          ).data()
    const event = data.event
    const revision = dose.responseVersion ?? 0
    const policy = user.reminderPolicy ?? defaults
    const expected = clockFor(dose, policy)
    if (['claim', 'expire', 'present', 'process'].includes(event)) {
      if (revision !== data.revision) return { claimed: false }
      return advance({ db, tx, ref, dose, rx, version, patient: user, now, foreground: true })
    }
    check(
      dose.status === 'pending_confirmation' &&
        now < expected.deadline &&
        !dose.responseAt &&
        revision === data.revision,
      'This reminder changed or its confirmation window ended. Check your schedule.',
    )
    check(['taken', 'skipped', 'snoozed'].includes(event), 'Invalid response.')
    const patch = {
      ...stopJob(),
      status: move('medication', dose.status, event),
      updatedAt: stamp(),
      responseVersion: revision + 1,
    }
    if (event === 'snoozed') {
      check(policy.snooze && snoozeOptions.includes(data.minutes), 'Select a supported snooze interval.')
      Object.assign(patch, enqueue(now + data.minutes * 60000), {
        reminderClock: FieldValue.delete(),
        followUps: 0,
        snoozedAt: stamp(),
      })
      patch.nextReminderAt = Timestamp.fromMillis(now + data.minutes * 60000)
    } else {
      patch.responseAt = stamp()
    }
    check(dose.scheduledAt.toMillis() <= now, 'This reminder is not due yet.')
    const commit =
      event === 'taken'
        ? await stageStock({
            tx,
            db,
            uid,
            now,
            id: dose.prescriptionId,
            rx,
            type: 'recorded_consumption',
            dose: { id: occurrenceId },
            version,
          })
        : null
    await notifyCircle(tx, db, uid, {
      actorId: uid,
      type: 'medication.' + (event === 'taken' ? 'confirmed' : event),
      action: 'medication',
      status: event,
      occurrenceId,
      medicine: version?.medicine || '',
    })
    const stock = commit?.()
    if (stock) tx.update(db.doc('prescriptions/' + dose.prescriptionId), { stock })
    tx.update(ref, patch)
    return { status: event }
  }
  const requests = db.collection('assistanceRequests')
  if (action === 'cancelHelp') {
    requireAccess(typeof data.id === 'string' && /^[A-Za-z0-9]{20}$/.test(data.id))
    const target = requests.doc(data.id)
    const request = (await tx.get(target)).data()
    requireAccess(request?.patientId === uid && request.kind !== 'escalation')
    check(request.status === 'pending', 'This request is no longer pending.')
    record(tx, db, uid, uid, 'assistance.cancelled', data.id)
    tx.update(target, { status: 'cancelled', cancelledAt: stamp() })
    for (const notification of request.notificationIds)
      tx.delete(db.collection('notifications').doc(notification))
    return {}
  }
  const existing = await tx.get(requests.where('patientId', '==', uid))
  const pending = existing.docs.find(
    (d) =>
      d.get('kind') !== 'escalation' &&
      ['pending', 'acknowledged'].includes(d.get('status')) &&
      d.get('occurrenceId') === occurrenceId,
  )
  if (pending) return { id: pending.id }
  const message = data.message ?? ''
  check(typeof message === 'string' && message.length <= 500, 'Use up to 500 characters for your message.')
  const family = await caregivers(tx, db, uid)
  check(family.length <= 450, 'Too many connections to send this request.')
  const target = requests.doc()
  const eventId = record(tx, db, uid, uid, 'assistance.requested', target.id)
  const notificationIds = family.map((link) =>
    notify(tx, db, link, { action: 'help', requestId: target.id, eventId }),
  )
  tx.create(target, {
    patientId: uid,
    occurrenceId,
    message: message.trim(),
    status: 'pending',
    createdAt: stamp(),
    notificationIds,
  })
  return { id: target.id }
}
