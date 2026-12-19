import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Bell, MessageSquare, ShieldCheck, Users } from 'lucide-react';
import { AlertBanner } from '../../components/common/AlertBanner';
import { ChatWindow } from '../../components/messages/ChatWindow';
import { ConversationList } from '../../components/messages/ConversationList';
import { useAuth } from '../../hooks/useAuth';
import {
  useConversationsOverview,
  useConversationThread,
} from '../../hooks/useMessaging';
import { parseConversationParticipants } from '../../utils/messageValidation';

export function MessagesPage() {
  const { firebaseUser, userProfile } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const {
    authorizedContacts,
    lockedContacts,
    totalUnreadMessages,
    loading: contactsLoading,
    error: contactsError,
  } = useConversationsOverview();

  const [selectedPeerUid, setSelectedPeerUid] = useState(null);
  const [mobileShowThread, setMobileShowThread] = useState(false);

  // Honor deep-links: ?user=<peerUid> or ?conversation=<uidA__uidB>
  useEffect(() => {
    const uid = firebaseUser?.uid;
    if (!uid) return;

    const paramUser = searchParams.get('user');
    const paramConv = searchParams.get('conversation');
    let requestedPeer = paramUser;
    if (!requestedPeer && paramConv) {
      const parts = parseConversationParticipants(paramConv);
      if (parts) {
        requestedPeer = parts[0] === uid ? parts[1] : parts[0];
      }
    }

    if (requestedPeer && requestedPeer !== selectedPeerUid) {
      setSelectedPeerUid(requestedPeer);
      setMobileShowThread(true);
      return;
    }

    // Default to the most recent authorized conversation on desktop if nothing is selected
    if (!selectedPeerUid && authorizedContacts.length > 0) {
      setSelectedPeerUid(authorizedContacts[0].peerUid);
    }
  }, [firebaseUser?.uid, searchParams, authorizedContacts, selectedPeerUid]);

  const selectedContact = useMemo(() => {
    if (!selectedPeerUid) return null;
    const found =
      authorizedContacts.find((c) => c.peerUid === selectedPeerUid) ||
      lockedContacts.find((c) => c.peerUid === selectedPeerUid);
    if (found) return found;

    // Fallback if a deep link points to a user who was recently removed/revoked
    return {
      peerUid: selectedPeerUid,
      name: 'Previous Connection',
      photo: '',
      profileTag: 'patient',
      relationship: '',
      canMessage: false,
      conversation: null,
      presence: null,
    };
  }, [selectedPeerUid, authorizedContacts, lockedContacts]);

  const thread = useConversationThread({
    currentUid: firebaseUser?.uid || null,
    currentProfile: userProfile,
    selectedContact,
  });

  const handleSelectPeer = (peerUid) => {
    setSelectedPeerUid(peerUid);
    setMobileShowThread(true);
    setSearchParams({ user: peerUid }, { replace: true });
  };

  return (
    <div className="container">
      <div className="page-header">
        <div>
          <h1 className="page-title">
            <span className="flex-row" style={{ gap: '0.55rem' }}>
              <MessageSquare size={26} color="#0f766e" />
              <span>Family &amp; Care Messages</span>
              {totalUnreadMessages > 0 && (
                <span className="badge badge-warning">{totalUnreadMessages} Unread</span>
              )}
            </span>
          </h1>
          <p className="page-subtitle">
            Private real-time conversations with accepted connections who have messaging enabled.
          </p>
        </div>

        <div className="flex-row">
          <Link to="/connections" className="btn btn-secondary btn-sm">
            <Users size={15} />
            <span>Manage Connections</span>
          </Link>
          <Link to="/notifications?tab=preferences" className="btn btn-secondary btn-sm">
            <Bell size={15} />
            <span>Message Alerts</span>
          </Link>
        </div>
      </div>

      {contactsError && (
        <div className="mb-2">
          <AlertBanner type="danger">{contactsError}</AlertBanner>
        </div>
      )}

      <div className="mb-2">
        <AlertBanner type="info">
          <span className="flex-row" style={{ gap: '0.45rem' }}>
            <ShieldCheck size={16} />
            <span>
              Messaging access is controlled strictly by each connection&apos;s{' '}
              <strong>Send messages</strong> permission — never by profile tags. Revoking permission
              immediately blocks further access while safely retaining message history.
            </span>
          </span>
        </AlertBanner>
      </div>

      <div className={`chat-shell ${mobileShowThread ? 'mobile-thread-open' : ''}`}>
        <ConversationList
          authorizedContacts={authorizedContacts}
          lockedContacts={lockedContacts}
          selectedPeerUid={selectedPeerUid}
          currentUid={firebaseUser?.uid || ''}
          loading={contactsLoading}
          onSelectPeer={handleSelectPeer}
        />

        <ChatWindow
          currentUid={firebaseUser?.uid || ''}
          selectedContact={selectedContact}
          messages={thread.messages}
          loading={thread.loading}
          loadingOlder={thread.loadingOlder}
          hasMore={thread.hasMore}
          error={thread.error}
          isOnline={thread.isOnline}
          onLoadOlder={thread.loadOlder}
          onSendMessage={thread.sendMessage}
          onRetryMessage={thread.retryMessage}
          onBackMobile={() => setMobileShowThread(false)}
        />
      </div>
    </div>
  );
}
