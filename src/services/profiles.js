import { doc, onSnapshot } from 'firebase/firestore'
import { db } from '../config/firebase'

export function watchProfile(uid, receive, fail) {
  return onSnapshot(doc(db, 'users', uid), { includeMetadataChanges: true }, snapshot => {
    // Wait for server confirmation before granting access.
    if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) {
      receive(null, true)
      return
    }
    receive(snapshot.data(), false)
  }, fail)
}
