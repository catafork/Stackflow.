import { useEffect, useMemo, useState } from 'react';
import {
  subscribeToIncomingDeletionRequests,
  subscribeToOutgoingDeletionRequests,
} from '../services/medicineDeletionService';
import { useAuth } from './useAuth';

export function useMedicineDeletionRequests() {
  const { firebaseUser } = useAuth();
  const uid = firebaseUser?.uid || null;

  const [incoming, setIncoming] = useState([]);
  const [outgoing, setOutgoing] = useState([]);
  const [loading, setLoading] = useState(Boolean(uid));

  useEffect(() => {
    if (!uid) {
      setIncoming([]);
      setOutgoing([]);
      setLoading(false);
      return undefined;
    }

    setLoading(true);
    let ready = 0;
    const mark = () => {
      ready += 1;
      if (ready >= 2) setLoading(false);
    };

    const unsubIn = subscribeToIncomingDeletionRequests(
      uid,
      (list) => {
        setIncoming(list);
        mark();
      },
      () => mark()
    );

    const unsubOut = subscribeToOutgoingDeletionRequests(
      uid,
      (list) => {
        setOutgoing(list);
        mark();
      },
      () => mark()
    );

    return () => {
      unsubIn();
      unsubOut();
    };
  }, [uid]);

  const pendingIncoming = useMemo(
    () => incoming.filter((r) => r.status === 'pending'),
    [incoming]
  );

  const pendingOutgoing = useMemo(
    () => outgoing.filter((r) => r.status === 'pending'),
    [outgoing]
  );

  const pendingByMedicineId = useMemo(() => {
    const map = {};
    for (const r of [...pendingIncoming, ...pendingOutgoing]) {
      if (r.medicineId) map[r.medicineId] = r;
    }
    return map;
  }, [pendingIncoming, pendingOutgoing]);

  return {
    incoming,
    outgoing,
    pendingIncoming,
    pendingOutgoing,
    pendingByMedicineId,
    loading,
  };
}
