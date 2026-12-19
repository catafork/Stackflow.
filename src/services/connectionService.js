import { collection, onSnapshot, query, where } from 'firebase/firestore'
import { auth, db } from '../config/firebase'

export async function clinical(action, payload) {
  let response, result
  try {
    const token = await auth.currentUser.getIdToken()
    response = await fetch('/api/clinical', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, action }),
      signal: AbortSignal.timeout(30000),
    })
    result = await response.json()
  } catch {
    throw new Error('Cannot reach the clinical service. Check your records before retrying.')
  }
  if (!response.ok) throw new Error(result.error || 'Request failed.')
  return result
}

export const issueCode = (timeZone) => clinical('code', { timeZone })
export const requestAccess = (code, relationship = '') =>
  clinical('request', { code: code.trim().toUpperCase(), relationship })
export const respond = (connectionId, status, monitoring = false) =>
  clinical('respond', { connectionId, status, monitoring })
export const updateSharing = (connectionId, phone, showCircle) =>
  clinical('sharing', { connectionId, phone, showCircle })
export const disconnect = (link) => clinical('disconnect', { connectionId: link.id, grantId: link.grantId })

export function watchRows(path, filters, receive, fail, options = []) {
  const constraints = Object.entries(filters).map(([key, value]) => where(key, '==', value))
  return onSnapshot(
    query(collection(db, path), ...constraints, ...options),
    { includeMetadataChanges: true },
    (snapshot) => {
      if (snapshot.metadata.fromCache) return receive(null)
      receive(snapshot.docs.map((row) => ({ ...row.data(), id: row.id })))
    },
    fail,
  )
}
export const watchConnections = (uid, role, receive, fail) =>
  watchRows('connections', { [role + 'Id']: uid }, receive, fail)
