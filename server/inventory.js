import { FieldValue, Timestamp } from 'firebase-admin/firestore'
import { check } from '../src/utils/medicationScheduler.js'
import { units, amountText, forecast } from '../src/utils/inventory.js'
import { caregivers, notify } from './family.js'
import { record } from './events.js'

const stamp = () => FieldValue.serverTimestamp()

// Stage reads before notifyCircle or other clinical writes. Commit inside the caller's transaction.
export async function stageStock({ tx, db, uid, now, id, rx, type, data = {}, dose, version }) {
  const ref = db.collection('supplies').doc(id)
  const previous = (await tx.get(ref)).data()
  const before = units(previous?.remaining)
  const stock = {
    ...previous,
    prescriptionId: id,
    patientId: rx.patientId,
    pharmacistId: rx.pharmacistId,
    initial: previous?.initial ?? rx.supplied ?? null,
    unit: rx.stockUnit || previous?.unit || 'units',
    perDose: rx.quantity ?? null,
    hours: previous?.hours ?? 72,
    revision: (previous?.revision || 0) + 1,
    status: rx.discontinued ? 'stopped' : 'tracking',
    updatedAt: stamp(),
  }
  let change = 0n,
    reason = typeof data.reason === 'string' ? data.reason.trim() : '',
    occurrenceId = null,
    reverses = null
  let balance = before
  const ledger = ref.collection('transactions')
  let key = 'entry-' + stock.revision
  if (type === 'initial_supply') {
    balance = change = units(rx.supplied)
    reason = 'Prescription issued'
  } else if (type === 'recorded_consumption') {
    if (!previous || before === null) return () => {}
    occurrenceId = dose.id
    key = 'dose-' + occurrenceId
    const quantity = units(version?.quantity)
    if (!quantity || quantity < 0n || (version.stockUnit || 'units') !== stock.unit) balance = null
    else {
      change = -quantity
      balance += change
    }
    reason = 'Patient recorded Taken'
  } else if (type === 'threshold') {
    check(Number.isInteger(data.hours) && data.hours >= 1 && data.hours <= 720, 'Choose 1 to 720 hours.')
    stock.hours = data.hours
  } else if (!['schedule', 'clock'].includes(type)) {
    check(reason && reason.length <= 160, 'Enter a reason up to 160 characters.')
    const value = ['number', 'string'].includes(typeof data.amount) ? units(data.amount) : null
    if (type === 'manual_correction') {
      check(value !== null && value >= 0n, 'Enter the current count.')
      stock.countRevision = stock.revision
      balance = value
      change = value - (before ?? 0n)
    } else {
      check(before !== null, 'Record a current count first.')
      if (type === 'reversal') {
        check(typeof data.entry === 'string' && /^[\w-]{1,150}$/.test(data.entry), 'Select a transaction.')
        const entry = (await tx.get(ledger.doc(data.entry))).data()
        check(
          entry &&
            entry.revision > (previous.countRevision ?? 0) &&
            ['refill', 'adjustment', 'recorded_consumption'].includes(entry.type) &&
            entry.change !== null,
          'Cannot reverse this entry.',
        )
        reverses = data.entry
        key = 'undo-' + reverses
        check(!(await tx.get(ledger.doc(key))).exists, 'Already reversed.')
        change = -units(entry.change)
        occurrenceId = entry.occurrenceId
      } else {
        check(
          ['adjustment', 'refill'].includes(type) && value && (type === 'adjustment' || value > 0n),
          'Enter a valid nonzero quantity, up to eight decimals.',
        )
        change = value
      }
      balance += change
      check(balance >= 0n, 'Check the current count before making this change.')
    }
    check(balance < 1000000000000000000n, 'Quantity too large.')
  }
  stock.remaining = balance === null ? null : amountText(balance)
  if (!rx.discontinued && (balance === null || balance < 0n)) stock.status = 'count needed'
  const projection = forecast(rx, now, stock)
  stock.exhaustionAt = projection?.depletion ? Timestamp.fromMillis(projection.depletion) : null
  stock.firstShortAt = projection?.firstShort ? Timestamp.fromMillis(projection.firstShort) : null
  const alert = !!projection?.soon
  const send = alert && !previous?.alert
  stock.alert = alert
  stock.checkAt = projection?.firstShort
    ? Timestamp.fromMillis(alert ? projection.firstShort : projection.firstShort - stock.hours * 3600000)
    : null
  const links = send ? await caregivers(tx, db, rx.patientId) : []
  return () => {
    if (reason && !['threshold', 'schedule', 'clock'].includes(type)) {
      tx.create(ledger.doc(key), {
        type,
        prescriptionId: id,
        occurrenceId,
        previous: previous?.remaining ?? null,
        change: balance === null ? null : amountText(change),
        result: stock.remaining,
        actorId: uid,
        reason,
        reverses,
        createdAt: stamp(),
        revision: stock.revision,
      })
    }
    tx.set(ref, stock)
    if (send) {
      const eventId = record(tx, db, uid, rx.patientId, 'supply.low', id)
      const message = {
        action: 'supply',
        category: 'supply',
        eventId,
        medicine: rx.medicine,
        prescriptionId: id,
        firstShortAt: stock.firstShortAt,
      }
      tx.create(db.doc('notifications/' + eventId), {
        ...message,
        recipientId: rx.patientId,
        patientId: rx.patientId,
        createdAt: stamp(),
        readAt: null,
      })
      for (const link of links) if (link.monitoring) notify(tx, db, link, message)
    }
    return stock
  }
}

export async function inventory({ tx, db, uid, user, now, data, requireAccess }) {
  const id = data.id
  requireAccess(typeof id === 'string' && /^[\w-]{1,100}$/.test(id))
  const target = db.doc('prescriptions/' + id)
  const rx = (await tx.get(target)).data()
  const patient = user?.role === 'patient' && rx?.patientId === uid
  if (!patient) {
    requireAccess(user?.role === 'pharmacist' && rx?.pharmacistId === uid)
    const link = (await tx.get(db.doc('connections/' + rx.connectionId))).data()
    requireAccess(link?.status === 'approved' && link.patientId === rx.patientId && link.pharmacistId === uid)
  }
  if (data.type === 'history') {
    const rows = await tx.get(
      db
        .doc('supplies/' + id)
        .collection('transactions')
        .orderBy('revision', 'desc')
        .limit(50),
    )
    return {
      rows: rows.docs.map((d) => ({ ...d.data(), id: d.id, createdAt: d.get('createdAt').toMillis() })),
    }
  }
  check(
    !rx.discontinued && data.revision === (rx.stock?.revision ?? 0) && data.version === rx.version,
    'Stock or schedule changed. Review and retry.',
  )
  check(
    ['refill', 'adjustment', 'manual_correction', 'reversal', 'threshold'].includes(data.type),
    'Invalid inventory action.',
  )
  const commit = await stageStock({ tx, db, uid, now, id, rx, type: data.type, data })
  tx.update(target, { stock: commit() })
  return {}
}

export async function runRefills(db) {
  const now = (await db.doc('workerState/clock').get()).readTime
  const due = await db.collection('supplies').where('checkAt', '<=', now).limit(32).get()
  for (const doc of due.docs)
    await db.runTransaction(async (tx) => {
      const target = db.doc('prescriptions/' + doc.id)
      const snap = await tx.get(target)
      const rx = snap.data()
      if (!rx?.stock?.checkAt || rx.stock.checkAt.toMillis() > snap.readTime.toMillis()) return
      const commit = await stageStock({
        tx,
        db,
        uid: 'system',
        now: snap.readTime.toMillis(),
        id: doc.id,
        rx,
        type: 'clock',
      })
      tx.update(target, { stock: commit() })
    })
}
