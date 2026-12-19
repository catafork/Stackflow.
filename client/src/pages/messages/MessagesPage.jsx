import { useEffect, useMemo, useState } from 'react';
import { MessageSquare, Phone } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { CallHistoryPanel } from '../../components/calls/CallHistoryPanel';
import { AlertBanner } from '../../components/common/AlertBanner';
import { ChatWindow } from '../../components/messages/ChatWindow';
import { ConversationList } from '../../components/messages/ConversationList';
import { usePreferences } from '../../context/PreferencesContext';
import { useAuth } from '../../hooks/useAuth';
import {
  useConversationsOverview,
  useConversationThread,
} from '../../hooks/useMessaging';
import { parseConversationParticipants } from '../../utils/messageValidation';

export function MessagesPage() {
  const { firebaseUser, userProfile } = useAuth();
  const { t } = usePreferences();
  const [searchParams, setSearchParams] = useSearchParams();

  const {
    authorizedContacts,
    lockedContacts,
    loading: contactsLoading,
    error: contactsError,
  } = useConversationsOverview();

  const [activeTab, setActiveTab] = useState(
    searchParams.get('tab') === 'calls' ? 'calls' : 'chats'
  );
  const [selectedPeerUid, setSelectedPeerUid] = useState(null);
  const [mobileShowThread, setMobileShowThread] = useState(false);

  useEffect(() => {
    if (searchParams.get('tab') === 'calls') {
      setActiveTab('calls');
    }
  }, [searchParams]);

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
    setActiveTab('chats');
    setSelectedPeerUid(peerUid);
    setMobileShowThread(true);
    setSearchParams({ user: peerUid }, { replace: true });
  };

  return (
    <div className="container">
      <div className="messages-top-header">
        <div className="home-greeting" style={{ marginBottom: 0 }}>
          <h1>{t('messages.title')}</h1>
        </div>

        <div className="messages-mode-tabs" role="tablist" aria-label={t('messages.title')}>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'chats'}
            className={`messages-mode-tab ${activeTab === 'chats' ? 'active' : ''}`}
            onClick={() => setActiveTab('chats')}
          >
            <MessageSquare size={15} />
            <span>{t('calls.chatsTab')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'calls'}
            className={`messages-mode-tab ${activeTab === 'calls' ? 'active' : ''}`}
            onClick={() => setActiveTab('calls')}
          >
            <Phone size={15} />
            <span>{t('calls.callsTab')}</span>
          </button>
        </div>
      </div>

      {contactsError && (
        <div className="mb-2">
          <AlertBanner type="danger">{contactsError}</AlertBanner>
        </div>
      )}

      {activeTab === 'calls' ? (
        <CallHistoryPanel
          currentUid={firebaseUser?.uid || ''}
          authorizedContacts={authorizedContacts}
          onOpenChatWithPeer={handleSelectPeer}
        />
      ) : (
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
      )}
    </div>
  );
}
