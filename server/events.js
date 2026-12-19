import { FieldValue } from 'firebase-admin/firestore'

// Called only inside the transaction that validates and applies the state transition.
export function record(tx, db, actorId, patientId, type, entityId, metadata = {}, eventId) {
  const ref = eventId ? db.collection('careEvents').doc(eventId) : db.collection('careEvents').doc()
  const scope = type.startsWith('connection.') ? 'connection' : 'care'
  tx.create(ref, {
    id: ref.id,
    actorId,
    patientId,
    entityId,
    type,
    scope,
    createdAt: FieldValue.serverTimestamp(),
    ...metadata,
  })
  return ref.id
}
