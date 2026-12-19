import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSharedConversationsOverviewContext } from '../context/RealtimeDataContext';
import {
  fetchOlderMessages,
  markConversationAsRead,
  sendConversationMessage,
  subscribeToConversationDoc,
  subscribeToLatestMessages,
  subscribeToUserPresence,
  updateUserPresence,
} from '../services/messageService';
import {
  buildConversationId,
  generateMessageId,
  MESSAGE_PAGE_SIZE,
} from '../utils/messageValidation';
import { toMillisSafe } from '../utils/reminderEngine';
import { sanitizePermissions } from '../utils/validation';
import { useAuth } from './useAuth';
import { useConnections } from './useConnections';

/**
 * Merges active incoming & outgoing connections by unique peer UID.
 * Classifies each active connection strictly by user-granted `sendMessages` permission
 * (never by Patient / Family Member / Pharmacist profile tags).
 */
export function useMessagingContacts() {
  const { firebaseUser } = useAuth();
  const { activeIncoming, activeOutgoing, loading, error } = useConnections();

  const contacts = useMemo(() => {
    const uid = firebaseUser?.uid;
    if (!uid) return [];

    const byPeer = {};

    for (const conn of activeIncoming) {
      const peerUid = conn.granteeId || conn.familyMemberId;
      if (!peerUid || peerUid === uid) continue;
      const perms = sanitizePermissions(conn.permissions);
      if (!byPeer[peerUid]) {
        byPeer[peerUid] = {
          peerUid,
          name: conn.granteeName || 'Connected User',
          email: conn.granteeEmail || '',
          photo: conn.granteePhoto || '',
          profileTag: conn.granteeTag || 'patient',
          relationship: conn.relationship || 'Care Connection',
          incomingConn: conn,
          outgoingConn: null,
          canMessage: false,
          grantedByMe: false,
          grantedByPeer: false,
          canViewPeerMedicines: false,
        };
      } else {
        byPeer[peerUid].incomingConn = conn;
      }
      if (perms.sendMessages) {
        byPeer[peerUid].grantedByMe = true;
        byPeer[peerUid].canMessage = true;
      }
    }

    for (const conn of activeOutgoing) {
      const peerUid = conn.ownerId || conn.patientId;
      if (!peerUid || peerUid === uid) continue;
      const perms = sanitizePermissions(conn.permissions);
      if (!byPeer[peerUid]) {
        byPeer[peerUid] = {
          peerUid,
          name: conn.ownerName || 'Connected User',
          email: conn.ownerEmail || '',
          photo: conn.ownerPhoto || '',
          profileTag: conn.ownerTag || 'patient',
          relationship: conn.relationship || 'Care Connection',
          incomingConn: null,
          outgoingConn: conn,
          canMessage: false,
          grantedByMe: false,
          grantedByPeer: false,
          canViewPeerMedicines: false,
        };
      } else {
        byPeer[peerUid].outgoingConn = conn;
      }
      if (perms.sendMessages) {
        byPeer[peerUid].grantedByPeer = true;
        byPeer[peerUid].canMessage = true;
      }
      if (perms.viewMedicines || perms.viewMedicineSchedules || perms.editMedicines) {
        byPeer[peerUid].canViewPeerMedicines = true;
      }
    }

    return Object.values(byPeer).map((c) => ({
      ...c,
      conversationId: buildConversationId(uid, c.peerUid),
    }));
  }, [firebaseUser?.uid, activeIncoming, activeOutgoing]);

  const authorizedContacts = useMemo(
    () => contacts.filter((c) => c.canMessage),
    [contacts]
  );

  const lockedContacts = useMemo(
    () => contacts.filter((c) => !c.canMessage),
    [contacts]
  );

  return {
    contacts,
    authorizedContacts,
    lockedContacts,
    loading,
    error,
  };
}

/**
 * Live subscriptions to canonical conversation metadata documents for all
 * currently authorized messaging contacts (avoids permission-denied query errors
 * when historical revoked conversations exist).
 */
export function useConversationsOverview() {
  const shared = useSharedConversationsOverviewContext();
  const { firebaseUser } = useAuth();
  const { authorizedContacts, lockedContacts, loading, error } = useMessagingContacts();
  const [conversationMap, setConversationMap] = useState({});
  const [presenceMap, setPresenceMap] = useState({});

  const authPeerKey = useMemo(
    () => authorizedContacts.map((c) => c.peerUid).sort().join(','),
    [authorizedContacts]
  );

  useEffect(() => {
    if (shared) return undefined;
    const uid = firebaseUser?.uid;
    if (!uid || authorizedContacts.length === 0) {
      setConversationMap({});
      setPresenceMap({});
      return undefined;
    }

    const unsubs = [];
    for (const contact of authorizedContacts) {
      unsubs.push(
        subscribeToConversationDoc(
          contact.conversationId,
          (docData) => {
            setConversationMap((prev) => ({
              ...prev,
              [contact.peerUid]: docData,
            }));
          },
          () => {
            setConversationMap((prev) => ({
              ...prev,
              [contact.peerUid]: null,
            }));
          }
        )
      );

      unsubs.push(
        subscribeToUserPresence(contact.peerUid, (presenceData) => {
          setPresenceMap((prev) => ({
            ...prev,
            [contact.peerUid]: presenceData,
          }));
        })
      );
    }

    return () => {
      unsubs.forEach((u) => u?.());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shared, firebaseUser?.uid, authPeerKey]);

  const sortedAuthorizedContacts = useMemo(() => {
    const uid = firebaseUser?.uid;
    return [...authorizedContacts]
      .map((contact) => {
        const conv = conversationMap[contact.peerUid] || null;
        const unreadCount = Number(conv?.unreadCounts?.[uid] || 0);
        const lastMessageAtMs = toMillisSafe(conv?.lastMessageAt);
        return {
          ...contact,
          conversation: conv,
          unreadCount,
          lastMessageAtMs,
          presence: presenceMap[contact.peerUid] || null,
        };
      })
      .sort((a, b) => {
        if (b.lastMessageAtMs !== a.lastMessageAtMs) {
          return b.lastMessageAtMs - a.lastMessageAtMs;
        }
        return a.name.localeCompare(b.name);
      });
  }, [authorizedContacts, conversationMap, presenceMap, firebaseUser?.uid]);

  const totalUnreadMessages = useMemo(
    () => sortedAuthorizedContacts.reduce((sum, c) => sum + c.unreadCount, 0),
    [sortedAuthorizedContacts]
  );

  const localValue = useMemo(
    () => ({
      authorizedContacts: sortedAuthorizedContacts,
      lockedContacts,
      conversationMap,
      presenceMap,
      totalUnreadMessages,
      loading,
      error,
    }),
    [
      sortedAuthorizedContacts,
      lockedContacts,
      conversationMap,
      presenceMap,
      totalUnreadMessages,
      loading,
      error,
    ]
  );

  return shared || localValue;
}

/**
 * Lightweight hook for Navbar unread messages badge + active presence heartbeat.
 */
export function useUnreadMessagesBadge() {
  const { totalUnreadMessages } = useConversationsOverview();
  return totalUnreadMessages;
}

export function usePresenceHeartbeat(enabled = true) {
  const { firebaseUser } = useAuth();
  const lastOnlineWriteRef = useRef(0);

  useEffect(() => {
    const uid = firebaseUser?.uid;
    if (!enabled || !uid) return undefined;

    // Throttle online=true writes (min 15s apart) to avoid Firestore write churn on rapid tab switches
    const beat = (isOnline, force = false) => {
      if (isOnline && !force) {
        const now = Date.now();
        if (now - lastOnlineWriteRef.current < 15000) return;
        lastOnlineWriteRef.current = now;
      } else if (isOnline) {
        lastOnlineWriteRef.current = Date.now();
      }
      updateUserPresence(uid, isOnline);
    };

    beat(true, true);
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        beat(true, true);
      }
    }, 120000);

    const onVisibility = () => {
      beat(document.visibilityState === 'visible' && navigator.onLine);
    };
    const onOnline = () => beat(true);
    const onOffline = () => beat(false, true);
    const onBeforeUnload = () => beat(false, true);

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('beforeunload', onBeforeUnload);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('beforeunload', onBeforeUnload);
      beat(false);
    };
  }, [enabled, firebaseUser?.uid]);
}

/**
 * Real-time message thread hook with cursor pagination, optimistic delivery status,
 * duplicate prevention, retry support, and automatic read receipts.
 */
export function useConversationThread({ currentUid, currentProfile, selectedContact }) {
  const peerUid = selectedContact?.peerUid || null;
  const canMessage = Boolean(selectedContact?.canMessage);
  const conversationId =
    currentUid && peerUid ? buildConversationId(currentUid, peerUid) : null;

  const [liveMessages, setLiveMessages] = useState([]);
  const [olderMessages, setOlderMessages] = useState([]);
  const [optimisticMessages, setOptimisticMessages] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState('');
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  const cursorDocRef = useRef(null);
  const hasLoadedOlderRef = useRef(false);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Subscribe to latest page of messages whenever authorized conversation changes
  useEffect(() => {
    setLiveMessages([]);
    setOlderMessages([]);
    setOptimisticMessages([]);
    setHasMore(false);
    setError('');
    cursorDocRef.current = null;
    hasLoadedOlderRef.current = false;

    if (!conversationId || !canMessage) {
      setLoading(false);
      return undefined;
    }

    setLoading(true);
    const unsub = subscribeToLatestMessages(
      conversationId,
      MESSAGE_PAGE_SIZE,
      ({ messages, oldestDoc, hasMore: more }) => {
        setLiveMessages(messages);
        if (!hasLoadedOlderRef.current) {
          cursorDocRef.current = oldestDoc;
          setHasMore(more);
        }
        // Clear any optimistic messages that have now appeared in Firestore
        const confirmedIds = new Set(messages.map((m) => m.id || m.messageId));
        setOptimisticMessages((prev) =>
          prev.filter((m) => !confirmedIds.has(m.messageId))
        );
        setLoading(false);
      },
      (err) => {
        setError(
          err?.code === 'permission-denied'
            ? 'Messaging access was revoked or is not active for this connection.'
            : err?.message || 'Unable to load conversation messages.'
        );
        setLoading(false);
      }
    );

    return () => unsub();
  }, [conversationId, canMessage]);

  // Combine older + live + optimistic messages cleanly without duplicates
  const messages = useMemo(() => {
    const byId = new Map();
    for (const m of olderMessages) {
      byId.set(m.id || m.messageId, m);
    }
    for (const m of liveMessages) {
      byId.set(m.id || m.messageId, m);
    }
    for (const m of optimisticMessages) {
      const id = m.id || m.messageId;
      if (!byId.has(id)) {
        byId.set(id, m);
      }
    }
    return Array.from(byId.values()).sort((a, b) => {
      const aMs = toMillisSafe(a.createdAt) || a.clientCreatedAtMs || 0;
      const bMs = toMillisSafe(b.createdAt) || b.clientCreatedAtMs || 0;
      return aMs - bMs;
    });
  }, [olderMessages, liveMessages, optimisticMessages]);

  // Automatically mark unread incoming messages as read when thread is open & visible
  useEffect(() => {
    if (!conversationId || !currentUid || !canMessage) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

    const unreadIncoming = liveMessages.filter(
      (m) => m.senderId !== currentUid && m.recipientId === currentUid && !m.read
    );
    const convUnreadCount = Number(
      selectedContact?.conversation?.unreadCounts?.[currentUid] || 0
    );

    if (unreadIncoming.length === 0 && convUnreadCount === 0) return;

    markConversationAsRead({
      conversationId,
      currentUid,
      unreadMessages: unreadIncoming,
      conversationExists: Boolean(selectedContact?.conversation),
    });
  }, [
    conversationId,
    currentUid,
    canMessage,
    liveMessages,
    selectedContact?.conversation,
  ]);

  const loadOlder = useCallback(async () => {
    if (!conversationId || !cursorDocRef.current || loadingOlder) return;
    setLoadingOlder(true);
    setError('');
    try {
      const res = await fetchOlderMessages(
        conversationId,
        cursorDocRef.current,
        MESSAGE_PAGE_SIZE
      );
      hasLoadedOlderRef.current = true;
      cursorDocRef.current = res.oldestDoc;
      setHasMore(res.hasMore);
      if (res.messages.length > 0) {
        setOlderMessages((prev) => [...res.messages, ...prev]);
      }
    } catch (err) {
      setError(err.message || 'Could not load earlier messages.');
    } finally {
      setLoadingOlder(false);
    }
  }, [conversationId, loadingOlder]);

  const sendMessage = useCallback(
    async ({
      text,
      messageType = 'text',
      medicineContext = null,
      location = null,
      retryMessageId = null,
    }) => {
      if (!currentUid || !peerUid || !canMessage) {
        throw new Error('Messaging permission is required to send messages.');
      }
      const messageId = retryMessageId || generateMessageId();
      const optimisticEntry = {
        id: messageId,
        messageId,
        conversationId,
        senderId: currentUid,
        senderName: currentProfile?.fullName || 'You',
        recipientId: peerUid,
        text:
          String(text || '').trim() ||
          (messageType === 'location' && location
            ? `Shared current location (${Number(location.latitude).toFixed(5)}, ${Number(location.longitude).toFixed(5)})`
            : ''),
        messageType,
        medicineContext,
        location,
        read: false,
        readAt: null,
        clientCreatedAtMs: Date.now(),
        createdAt: new Date(),
        deliveryState: 'sending',
        errorMessage: '',
      };

      setOptimisticMessages((prev) => {
        const filtered = prev.filter((m) => m.messageId !== messageId);
        return [...filtered, optimisticEntry];
      });
      setError('');

      try {
        await sendConversationMessage({
          currentUid,
          currentProfile,
          peerUid,
          peerProfile: {
            fullName: selectedContact.name,
            profileImage: selectedContact.photo,
            profileTag: selectedContact.profileTag,
          },
          text,
          messageType,
          medicineContext,
          location,
          existingMessageId: messageId,
        });
        setOptimisticMessages((prev) =>
          prev.map((m) =>
            m.messageId === messageId ? { ...m, deliveryState: 'sent', errorMessage: '' } : m
          )
        );
      } catch (err) {
        setOptimisticMessages((prev) =>
          prev.map((m) =>
            m.messageId === messageId
              ? {
                  ...m,
                  deliveryState: 'failed',
                  errorMessage: err.message || 'Delivery failed.',
                }
              : m
          )
        );
        throw err;
      }
    },
    [currentUid, currentProfile, peerUid, canMessage, conversationId, selectedContact]
  );

  const retryMessage = useCallback(
    async (failedMsg) => {
      if (!failedMsg) return;
      return sendMessage({
        text: failedMsg.text,
        messageType: failedMsg.messageType,
        medicineContext: failedMsg.medicineContext,
        location: failedMsg.location || null,
        retryMessageId: failedMsg.messageId,
      });
    },
    [sendMessage]
  );

  return {
    conversationId,
    messages,
    loading,
    loadingOlder,
    hasMore,
    error,
    isOnline,
    loadOlder,
    sendMessage,
    retryMessage,
  };
}
