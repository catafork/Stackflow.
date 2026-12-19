import { useEffect, useMemo, useState } from 'react';
import {
  subscribeToIncomingConnections,
  subscribeToOutgoingConnections,
} from '../services/connectionService';
import { useAuth } from './useAuth';

const PAST_STATUSES = new Set(['declined', 'revoked', 'cancelled', 'expired']);

/**
 * Live hook for user-controlled connections:
 * - incoming: people who requested / received access to MY data (I am owner)
 * - outgoing: people I requested / received access from (I am grantee)
 */
export function useConnections() {
  const { firebaseUser } = useAuth();
  const [incoming, setIncoming] = useState([]);
  const [outgoing, setOutgoing] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!firebaseUser?.uid) {
      setIncoming([]);
      setOutgoing([]);
      setLoading(false);
      return undefined;
    }

    setLoading(true);
    setError('');
    let inReady = false;
    let outReady = false;

    const markReady = () => {
      if (inReady && outReady) setLoading(false);
    };

    const unsubIn = subscribeToIncomingConnections(
      firebaseUser.uid,
      (list) => {
        setIncoming(list);
        inReady = true;
        markReady();
      },
      (err) => {
        setError(err.message || 'Unable to load incoming connections.');
        inReady = true;
        markReady();
      }
    );

    const unsubOut = subscribeToOutgoingConnections(
      firebaseUser.uid,
      (list) => {
        setOutgoing(list);
        outReady = true;
        markReady();
      },
      (err) => {
        setError(err.message || 'Unable to load connected accounts.');
        outReady = true;
        markReady();
      }
    );

    return () => {
      unsubIn();
      unsubOut();
    };
  }, [firebaseUser?.uid]);

  const pendingIncoming = useMemo(
    () => incoming.filter((c) => c.accessStatus === 'pending'),
    [incoming]
  );

  const activeIncoming = useMemo(
    () => incoming.filter((c) => c.accessStatus === 'active'),
    [incoming]
  );

  const pastIncoming = useMemo(
    () => incoming.filter((c) => PAST_STATUSES.has(c.accessStatus)),
    [incoming]
  );

  const activeOutgoing = useMemo(
    () => outgoing.filter((c) => c.accessStatus === 'active'),
    [outgoing]
  );

  const pendingOutgoing = useMemo(
    () => outgoing.filter((c) => c.accessStatus === 'pending'),
    [outgoing]
  );

  const pastOutgoing = useMemo(
    () => outgoing.filter((c) => PAST_STATUSES.has(c.accessStatus)),
    [outgoing]
  );

  const outgoingByOwnerId = useMemo(() => {
    const map = {};
    for (const conn of activeOutgoing) {
      const ownerId = conn.ownerId || conn.patientId;
      if (ownerId) map[ownerId] = conn;
    }
    return map;
  }, [activeOutgoing]);

  return {
    incoming,
    outgoing,
    pendingIncoming,
    activeIncoming,
    pastIncoming,
    activeOutgoing,
    pendingOutgoing,
    pastOutgoing,
    outgoingByOwnerId,
    loading,
    error,
  };
}
