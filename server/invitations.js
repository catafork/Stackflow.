import { randomBytes, randomInt, createHash } from 'node:crypto'
import { Timestamp, FieldValue } from 'firebase-admin/firestore'
import { check, plan, zoneOf } from '../src/utils/medicationScheduler.js'
import { record } from './events.js'

const ttl = 15 * 60000
const stamp = () => FieldValue.serverTimestamp()
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export const digest = (value) => createHash('sha256').update(value).digest('hex')
const unavailable = 'Invitation unavailable. Check your account and ask the sender for a fresh code.'
const roles = {
  pharmacy: ['pharmacist', 'patient'],
  family: ['patient', 'family'],
  activation: ['pharmacist', 'patient'],
}
export const invitationActions = [
  'issueInvite',
  'reviewInvite',
  'redeemInvite',
  'revokeInvite',
  'listInvites',
]
export const connectionId = (member, patient) =>
  Buffer.from(JSON.stringify([member, patient])).toString('hex')

// Commit the attempt independently. Invalid credentials must not roll back throttling.
export async function limitAttempts(db, uid, bucket) {
  const target = db.doc('invitationLimits/' + digest(JSON.stringify([uid, bucket])))
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(target)
    const now = snap.readTime.toMillis()
    const reset = snap.get('resetAt')?.toMillis() ?? 0
    const count = now < reset ? snap.get('count') : 0
    check(count < (bucket === 'issue' ? 20 : 12), 'Too many attempts. Try again in 15 minutes.')
    tx.set(target, { count: count + 1, resetAt: Timestamp.fromMillis(now < reset ? reset : now + ttl) })
  })
}
const expire = (tx, ref) =>
  tx.update(ref, { status: 'expired', expiredAt: stamp(), draft: FieldValue.delete() })
function publicState(doc) {
  const { type, status, createdAt, expiresAt, resourceId } = doc.data()
  return {
    id: doc.id,
    type,
    status,
    createdAt: createdAt.toMillis(),
    expiresAt: expiresAt.toMillis(),
    resourceId,
  }
}

export async function invitation({ tx, db, uid, user, now, action, data, requireAccess, save }) {
  requireAccess(!!user)
  const invites = db.collection('invitations')
  const lookup = db.collection('invitationKeys')
  const read = async (path, id) => (await tx.get(db.collection(path).doc(id))).data()
  if (action === 'listInvites') {
    const rows = await tx.get(
      invites
        .where('issuerId', '==', uid)
        .where('status', '==', 'active')
        .orderBy('createdAt', 'desc')
        .limit(40),
    )
    const active = []
    for (const doc of rows.docs) {
      if (doc.get('expiresAt').toMillis() <= now) expire(tx, doc.ref)
      else active.push(publicState(doc))
    }
    return { active }
  }
  if (action === 'issueInvite') {
    const type = data.type
    requireAccess(typeof type === 'string' && Object.hasOwn(roles, type) && user.role === roles[type][0])
    const target = invites.doc()
    const token = randomBytes(32).toString('base64url')
    const code = Array.from({ length: 10 }, () => alphabet[randomInt(alphabet.length)]).join('')
    const row = {
      type,
      issuerId: uid,
      recipientRole: roles[type][1],
      recipientId: null,
      resourceId: uid,
      createdAt: stamp(),
      expiresAt: Timestamp.fromMillis(now + ttl),
      status: 'active',
      redeemedAt: null,
      revokedAt: null,
    }
    if (type === 'activation') {
      requireAccess(typeof data.connectionId === 'string' && /^[a-f0-9]{4,1400}$/.test(data.connectionId))
      const link = await read('connections', data.connectionId)
      requireAccess(link?.status === 'approved' && link.pharmacistId === uid && !!link.grantId)
      const patient = await read('users', link.patientId)
      requireAccess(patient?.role === 'patient')
      check(
        data.form?.timeZone === zoneOf(patient.timeZone),
        'Patient time zone changed. Review the schedule.',
      )
      const { details, instants } = plan(data.form, data.form.timeZone, now)
      Object.assign(row, {
        draft: details,
        expiresAt: Timestamp.fromMillis(Math.min(now + ttl, instants[0])),
        firstAt: instants[0],
        resourceId: target.id,
        recipientId: link.patientId,
        connectionId: data.connectionId,
        grantId: link.grantId,
      })
    }
    for (const secret of [token, code])
      tx.create(lookup.doc(digest(secret)), { invitationId: target.id, expiresAt: row.expiresAt })
    tx.create(target, row)
    return { id: target.id, type, code, token, expiresAt: row.expiresAt.toMillis() }
  }
  let id = data.id
  if (action !== 'revokeInvite') {
    const secret = data.secret
    check(
      typeof secret === 'string' && (/^[A-Z2-9]{10}$/.test(secret) || /^[A-Za-z0-9_-]{43}$/.test(secret)),
      unavailable,
    )
    id = (await read('invitationKeys', digest(secret)))?.invitationId
  }
  check(typeof id === 'string' && /^[A-Za-z0-9]{20}$/.test(id), unavailable)
  const ref = invites.doc(id)
  const row = (await tx.get(ref)).data()
  check(row?.status === 'active', unavailable)
  if (action === 'revokeInvite') requireAccess(row.issuerId === uid)
  if (row.expiresAt.toMillis() <= now) {
    expire(tx, ref)
    return { expired: true }
  }
  if (action === 'revokeInvite') {
    tx.update(ref, { status: 'revoked', revokedBy: uid, revokedAt: stamp(), draft: FieldValue.delete() })
    return { status: 'revoked' }
  }
  const { type, issuerId } = row
  requireAccess(
    uid !== issuerId && user.role === row.recipientRole && (!row.recipientId || row.recipientId === uid),
  )
  const issuer = await read('users', issuerId)
  requireAccess(issuer?.role === roles[type][0])
  const preview = { id, type, expiresAt: row.expiresAt.toMillis() }
  let link
  if (type === 'activation') {
    link = await read('connections', row.connectionId)
    requireAccess(
      link?.status === 'approved' &&
        link.grantId === row.grantId &&
        link.pharmacistId === issuerId &&
        link.patientId === uid,
    )
    check(
      row.firstAt > now && row.draft.timeZone === zoneOf(user.timeZone),
      'Schedule changed or first reminder passed. Ask for a new schedule.',
    )
    preview.form = row.draft
  }
  if (type !== 'family') preview.pharmacist = issuer.displayName || 'Pharmacist · ' + issuerId.slice(-6)
  if (action === 'reviewInvite') {
    const ticket = randomBytes(32).toString('base64url')
    tx.set(ref.collection('reviews').doc(digest(uid)), { hash: digest(ticket), createdAt: stamp() })
    return { ...preview, ticket }
  }
  check(
    data.id === id && data.type === type && typeof data.ticket === 'string' && data.ticket.length === 43,
    unavailable,
  )
  const review = await tx.get(ref.collection('reviews').doc(digest(uid)))
  check(review.get('hash') === digest(data.ticket), 'Review this invitation again before confirming.')
  let resourceId
  if (type === 'activation') {
    resourceId = row.resourceId
    await save({
      uid: issuerId,
      user: issuer,
      patient: user,
      link,
      data: { id: resourceId, connectionId: row.connectionId, form: row.draft },
    })
  } else {
    const family = type === 'family'
    const patientId = family ? issuerId : uid
    const member = family ? uid : issuerId
    resourceId = connectionId(member, patientId)
    const existing = await read('connections', resourceId)
    check(!['pending', 'approved'].includes(existing?.status), 'Already connected or awaiting approval.')
    const state = family ? 'pending' : 'approved'
    record(tx, db, uid, patientId, 'connection.' + (family ? 'requested' : 'approved'), resourceId)
    tx.set(db.collection('connections').doc(resourceId), {
      patientId,
      status: state,
      createdAt: stamp(),
      updatedAt: stamp(),
      monitoring: false,
      ...(family
        ? { familyId: uid, familyName: user.displayName || uid, relationship: '' }
        : {
            pharmacistId: issuerId,
            pharmacistName: issuer.displayName || issuerId,
            patientName: user.displayName || uid,
            timeZone: zoneOf(user.timeZone),
            grantId: randomBytes(16).toString('hex'),
          }),
    })
  }
  tx.delete(review.ref)
  tx.update(ref, {
    resourceId,
    status: 'redeemed',
    redeemedAt: stamp(),
    redeemedBy: uid,
    draft: FieldValue.delete(),
  })
  return { status: 'redeemed' }
}
