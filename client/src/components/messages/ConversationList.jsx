import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Lock, MessageSquare, Search, Users } from 'lucide-react';
import {
  formatConversationPreviewTime,
  formatPresenceStatus,
} from '../../utils/messageValidation';
import { getProfileTagLabel } from '../../utils/validation';

function getInitials(name = 'U') {
  return String(name)
    .split(' ')
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

export function ConversationList({
  authorizedContacts = [],
  lockedContacts = [],
  selectedPeerUid = null,
  currentUid = '',
  loading = false,
  onSelectPeer,
}) {
  const [searchQuery, setSearchQuery] = useState('');

  const filteredAuthorized = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return authorizedContacts;
    return authorizedContacts.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.conversation?.lastMessageText || '').toLowerCase().includes(q) ||
        getProfileTagLabel(c.profileTag).toLowerCase().includes(q)
    );
  }, [authorizedContacts, searchQuery]);

  const filteredLocked = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return lockedContacts;
    return lockedContacts.filter((c) => c.name.toLowerCase().includes(q));
  }, [lockedContacts, searchQuery]);

  return (
    <aside className="chat-sidebar" aria-label="Conversations">
      <div className="chat-sidebar-header">
        <div className="flex-between" style={{ marginBottom: '0.65rem' }}>
          <div className="flex-row" style={{ gap: '0.45rem' }}>
            <MessageSquare size={18} color="#0f766e" />
            <h2 className="card-title" style={{ margin: 0, fontSize: '1.05rem' }}>
              Conversations
            </h2>
          </div>
          <span className="badge badge-neutral">{authorizedContacts.length}</span>
        </div>

        <div className="search-input-wrap">
          <Search size={15} className="search-icon" />
          <input
            type="search"
            className="input"
            placeholder="Search connected users..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search conversations"
          />
        </div>
      </div>

      <div className="chat-sidebar-list">
        {loading ? (
          <div className="text-muted text-sm" style={{ padding: '1rem' }}>
            Loading connected conversations...
          </div>
        ) : filteredAuthorized.length === 0 && filteredLocked.length === 0 ? (
          <div className="empty-state" style={{ margin: '0.75rem', padding: '1.35rem 1rem' }}>
            <Users size={26} color="#64748b" style={{ marginBottom: '0.5rem' }} />
            <div style={{ fontWeight: 700, marginBottom: '0.3rem' }}>
              {searchQuery ? 'No matching conversations' : 'No messaging contacts yet'}
            </div>
            <p className="text-muted text-sm" style={{ margin: '0 0 0.85rem' }}>
              {searchQuery
                ? 'Try a different name or clear the search filter.'
                : 'Connect with a loved one or caregiver using an invite code and enable "Send messages" permission.'}
            </p>
            {!searchQuery && (
              <Link to="/connections" className="btn btn-primary btn-sm">
                Manage Connections
              </Link>
            )}
          </div>
        ) : (
          <>
            {filteredAuthorized.map((contact) => {
              const selected = contact.peerUid === selectedPeerUid;
              const presence = formatPresenceStatus(contact.presence);
              const conv = contact.conversation;
              const previewTime = formatConversationPreviewTime(conv?.lastMessageAt);
              const isOwnLast = conv?.lastMessageSenderId === currentUid;
              const previewText = conv?.lastMessageText
                ? `${isOwnLast ? 'You: ' : ''}${conv.lastMessageText}`
                : 'Start a private care conversation';

              return (
                <button
                  key={contact.peerUid}
                  type="button"
                  className={`chat-contact-item ${selected ? 'active' : ''}`}
                  onClick={() => onSelectPeer(contact.peerUid)}
                  aria-current={selected ? 'true' : undefined}
                >
                  <div className="chat-avatar-wrap">
                    {contact.photo ? (
                      <img src={contact.photo} alt={contact.name} className="avatar avatar-sm" />
                    ) : (
                      <span className="avatar avatar-sm" aria-hidden="true">
                        {getInitials(contact.name)}
                      </span>
                    )}
                    <span
                      className={`presence-dot ${presence.isOnline ? 'online' : 'offline'}`}
                      title={presence.label}
                    />
                  </div>

                  <div className="chat-contact-body">
                    <div className="flex-between" style={{ gap: '0.4rem' }}>
                      <span className="chat-contact-name">{contact.name}</span>
                      {previewTime && (
                        <span className="chat-contact-time">{previewTime}</span>
                      )}
                    </div>

                    <div className="flex-between" style={{ gap: '0.4rem', marginTop: '0.2rem' }}>
                      <span className="chat-contact-preview">{previewText}</span>
                      {contact.unreadCount > 0 && (
                        <span
                          className="nav-badge-count"
                          aria-label={`${contact.unreadCount} unread messages`}
                        >
                          {contact.unreadCount > 99 ? '99+' : contact.unreadCount}
                        </span>
                      )}
                    </div>

                    <div className="flex-row" style={{ gap: '0.35rem', marginTop: '0.25rem' }}>
                      <span
                        className="badge badge-info"
                        style={{ fontSize: '0.7rem', padding: '0.08rem 0.45rem' }}
                      >
                        {getProfileTagLabel(contact.profileTag)}
                      </span>
                      <span className="text-muted" style={{ fontSize: '0.72rem' }}>
                        {presence.label}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}

            {filteredLocked.length > 0 && (
              <div className="chat-locked-section">
                <div className="chat-locked-heading">
                  <Lock size={13} />
                  <span>Connected — Messaging Disabled ({filteredLocked.length})</span>
                </div>
                {filteredLocked.map((contact) => {
                  const selected = contact.peerUid === selectedPeerUid;
                  return (
                    <button
                      key={contact.peerUid}
                      type="button"
                      className={`chat-contact-item locked ${selected ? 'active' : ''}`}
                      onClick={() => onSelectPeer(contact.peerUid)}
                    >
                      <span className="avatar avatar-sm" aria-hidden="true">
                        {getInitials(contact.name)}
                      </span>
                      <div className="chat-contact-body">
                        <div className="flex-between">
                          <span className="chat-contact-name">{contact.name}</span>
                          <Lock size={13} color="#64748b" />
                        </div>
                        <span className="chat-contact-preview">
                          Enable &quot;Send messages&quot; permission to chat
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
