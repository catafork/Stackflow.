import { useEffect, useMemo, useState } from 'react';
import { useSharedConnectionsContext } from '../context/RealtimeDataContext';
import {
  subscribeToIncomingConnections,
  subscribeToOutgoingConnections,
} from '../services/connectionService';
import { useAuth } from './useAuth';

const PAST_STATUSES = new Set(['declined', 'revoked', 'cancelled', 'expired']);

/**
 * Live hook for user-controlled connections:
 * - Reads from the shared single-instance RealtimeDataProvider when mounted in App
 *   (zero duplicate Firestore onSnapshot listeners across routes/components).
 * - Falls back to local listeners automatically when mounted standalone (e.g. unit tests).
 */
export function useConnections() {
  const shared = useSharedConnectionsContext();
  const { firebaseUser } = useAuth();
  const [incoming, setIncoming] = useState([]);
  const [outgoing, setOutgoing] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (shared) return undefined;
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
  }, [shared, firebaseUser?.uid]);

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

  const localValue = useMemo(
    () => ({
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
    }),
    [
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
    ]
  );

  return shared || localValue;
}
