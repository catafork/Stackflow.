import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase/firebaseConfig';
import {
  generateEmergencyContactId,
  sortEmergencyContacts,
  validateEmergencyContact,
} from '../utils/emergencyValidation';
import { withTimeout } from '../utils/firestoreHelpers';

const CONTACTS_COL = 'emergencyContacts';

/**
 * Real-time listener for a user's emergency contacts.
 * Enforced in Firestore Rules: accessible only by owner or connected users with `viewEmergencyContact`.
 */
export function subscribeToEmergencyContacts(ownerId, onData, onError) {
  if (!ownerId) {
    onData([]);
    return () => {};
  }

  const q = query(collection(db, CONTACTS_COL), where('ownerId', '==', ownerId));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => ({
        ...d.data(),
        contactId: d.data().contactId || d.id,
      }));
      onData(sortEmergencyContacts(items));
    },
    (err) => {
      onError?.(err);
    }
  );
}

/**
 * Adds a new emergency contact (external contact OR explicitly selected connected user).
 * If priority === 'primary', any existing primary contact is safely demoted to 'secondary'.
 */
export async function addEmergencyContact({
  ownerId,
  values,
  existingContacts = [],
  linkedConnectionId = '',
  linkedUserId = '',
}) {
  if (!ownerId) throw new Error('You must be signed in to add an emergency contact.');
  const errors = validateEmergencyContact(values);
  if (Object.keys(errors).length > 0) {
    throw new Error(Object.values(errors)[0]);
  }

  const contactId = generateEmergencyContactId();
  const priority =
    values.priority === 'primary' || existingContacts.length === 0 ? 'primary' : 'secondary';

  const maxOrder = existingContacts.reduce(
    (max, c) => Math.max(max, Number.isFinite(Number(c.priorityOrder)) ? Number(c.priorityOrder) : 0),
    0
  );
  const priorityOrder = priority === 'primary' ? 0 : maxOrder + 1;

  const batch = writeBatch(db);

  if (priority === 'primary') {
    for (const existing of existingContacts) {
      if (existing.priority === 'primary') {
        const ref = doc(db, CONTACTS_COL, existing.contactId);
        batch.update(ref, {
          priority: 'secondary',
          priorityOrder: Math.max(1, Number(existing.priorityOrder) || 1),
          updatedAt: serverTimestamp(),
        });
      }
    }
  }

  const payload = {
    contactId,
    ownerId,
    fullName: String(values.fullName || '').trim(),
    relationship: String(values.relationship || '').trim(),
    phoneNumber: String(values.phoneNumber || '').trim(),
    email: String(values.email || '').trim().toLowerCase(),
    notes: String(values.notes || '').trim(),
    priority,
    priorityOrder,
    linkedConnectionId: String(linkedConnectionId || '').trim(),
    linkedUserId: String(linkedUserId || '').trim(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  batch.set(doc(db, CONTACTS_COL, contactId), payload);
  await withTimeout(batch.commit(), 15000, 'Saving emergency contact');
  return payload;
}

/**
 * Updates an existing emergency contact owned by the signed-in user.
 */
export async function updateEmergencyContact({
  ownerId,
  contact,
  values,
  existingContacts = [],
}) {
  if (!ownerId || !contact?.contactId) {
    throw new Error('Invalid emergency contact reference.');
  }
  const errors = validateEmergencyContact(values);
  if (Object.keys(errors).length > 0) {
    throw new Error(Object.values(errors)[0]);
  }

  const nextPriority = values.priority === 'primary' ? 'primary' : 'secondary';
  const batch = writeBatch(db);

  if (nextPriority === 'primary') {
    for (const other of existingContacts) {
      if (other.contactId !== contact.contactId && other.priority === 'primary') {
        batch.update(doc(db, CONTACTS_COL, other.contactId), {
          priority: 'secondary',
          priorityOrder: Math.max(1, Number(other.priorityOrder) || 1),
          updatedAt: serverTimestamp(),
        });
      }
    }
  }

  batch.update(doc(db, CONTACTS_COL, contact.contactId), {
    fullName: String(values.fullName || '').trim(),
    relationship: String(values.relationship || '').trim(),
    phoneNumber: String(values.phoneNumber || '').trim(),
    email: String(values.email || '').trim().toLowerCase(),
    notes: String(values.notes || '').trim(),
    priority: nextPriority,
    priorityOrder:
      nextPriority === 'primary'
        ? 0
        : Math.max(1, Number(contact.priorityOrder) || 1),
    updatedAt: serverTimestamp(),
  });

  await withTimeout(batch.commit(), 15000, 'Updating emergency contact');
}

/**
 * Promotes a contact to Primary and demotes any previous Primary contact to Secondary.
 */
export async function setPrimaryEmergencyContact({ contactId, existingContacts = [] }) {
  if (!contactId) return;
  const batch = writeBatch(db);

  existingContacts.forEach((item, idx) => {
    const ref = doc(db, CONTACTS_COL, item.contactId);
    if (item.contactId === contactId) {
      batch.update(ref, {
        priority: 'primary',
        priorityOrder: 0,
        updatedAt: serverTimestamp(),
      });
    } else if (item.priority === 'primary') {
      batch.update(ref, {
        priority: 'secondary',
        priorityOrder: idx + 1,
        updatedAt: serverTimestamp(),
      });
    }
  });

  await withTimeout(batch.commit(), 15000, 'Setting primary emergency contact');
}

/**
 * Reorders secondary emergency contacts (or any adjacent contacts within the same priority group).
 */
export async function reorderEmergencyContacts(orderedIds = []) {
  if (!Array.isArray(orderedIds) || orderedIds.length === 0) return;
  const batch = writeBatch(db);
  orderedIds.forEach((contactId, index) => {
    batch.update(doc(db, CONTACTS_COL, contactId), {
      priorityOrder: index,
      updatedAt: serverTimestamp(),
    });
  });
  await withTimeout(batch.commit(), 15000, 'Reordering emergency contacts');
}

/**
 * Permanently deletes an emergency contact document.
 */
export async function removeEmergencyContact(contactId) {
  if (!contactId) return;
  await withTimeout(deleteDoc(doc(db, CONTACTS_COL, contactId)), 15000, 'Removing emergency contact');
}

/**
 * Fallback helper for legacy single-contact sync if needed.
 */
export async function ensureEmergencyContactRecord(contactId, data) {
  await setDoc(doc(db, CONTACTS_COL, contactId), {
    ...data,
    contactId,
    updatedAt: serverTimestamp(),
  });
}

export async function updateEmergencyContactNotes(contactId, notes) {
  await updateDoc(doc(db, CONTACTS_COL, contactId), {
    notes: String(notes || '').trim(),
    updatedAt: serverTimestamp(),
  });
}
