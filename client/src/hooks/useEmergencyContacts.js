import { useEffect, useMemo, useState } from 'react';
import { subscribeToEmergencyContacts } from '../services/emergencyContactService';

/**
 * Live hook subscribing to a user's emergency contacts.
 * Returns primaryContact, secondaryContacts, and full sorted contacts list.
 */
export function useEmergencyContacts(ownerId, enabled = true) {
  const [contacts, setContacts] = useState([]);
  const [loading, setLoading] = useState(Boolean(ownerId && enabled));
  const [error, setError] = useState('');

  useEffect(() => {
    if (!ownerId || !enabled) {
      setContacts([]);
      setLoading(false);
      setError('');
      return undefined;
    }

    setLoading(true);
    setError('');
    const unsub = subscribeToEmergencyContacts(
      ownerId,
      (list) => {
        setContacts(list);
        setLoading(false);
      },
      (err) => {
        setContacts([]);
        setError(
          err?.code === 'permission-denied'
            ? 'You do not have permission to view this user’s emergency contacts.'
            : err?.message || 'Unable to load emergency contacts.'
        );
        setLoading(false);
      }
    );

    return () => unsub();
  }, [ownerId, enabled]);

  const primaryContact = useMemo(
    () => contacts.find((c) => c.priority === 'primary') || contacts[0] || null,
    [contacts]
  );

  const secondaryContacts = useMemo(() => {
    if (!primaryContact) return [];
    return contacts.filter((c) => c.contactId !== primaryContact.contactId);
  }, [contacts, primaryContact]);

  return {
    contacts,
    primaryContact,
    secondaryContacts,
    loading,
    error,
  };
}
