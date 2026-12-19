import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Lock, Search, Users } from 'lucide-react';
import {
  formatConversationPreviewTime,
  formatPresenceStatus,
} from '../../utils/messageValidation';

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
        (c.conversation?.lastMessageText || '').toLowerCase().includes(q)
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
        <div className="search-input-wrap">
          <Search size={16} className="search-icon" />
          <input
            type="search"
            className="input"
            style={{ borderRadius: '14px', background: 'var(--surface-muted)' }}
            placeholder="Search family conversations..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search conversations"
          />
        </div>
      </div>

      <div className="chat-sidebar-list" style={{ gap: '0.55rem', padding: '0.75rem' }}>
        {loading ? (
          <div className="text-muted text-sm" style={{ padding: '1rem' }}>
            Loading conversations...
          </div>
        ) : filteredAuthorized.length === 0 && filteredLocked.length === 0 ? (
          <div className="empty-state" style={{ margin: '0.5rem', padding: '1.35rem 1rem' }}>
            <Users size={26} color="#64748b" style={{ marginBottom: '0.5rem' }} />
            <div style={{ fontWeight: 700, marginBottom: '0.3rem' }}>
              {searchQuery ? 'No matching conversations' : 'No conversations yet'}
            </div>
            <p className="text-muted text-sm" style={{ margin: '0 0 0.85rem' }}>
              {searchQuery
                ? 'Try another search term.'
                : 'Connect with a family member and turn on messaging to start chatting.'}
            </p>
            {!searchQuery && (
              <Link to="/connections" className="btn btn-primary btn-sm">
                Go to Family
              </Link>
            )}
          </div>
        ) : (
          <>
            {filteredAuthorized.map((contact, idx) => {
              const selected = contact.peerUid === selectedPeerUid;
              const presence = formatPresenceStatus(contact.presence);
              const conv = contact.conversation;
              const previewTime = formatConversationPreviewTime(conv?.lastMessageAt);
              const isOwnLast = conv?.lastMessageSenderId === currentUid;
              const previewText = conv?.lastMessageText
                ? `${isOwnLast ? 'You: ' : ''}${conv.lastMessageText}`
                : 'Tap to start chatting in real time';
              const hasUnread = contact.unreadCount > 0;

              return (
                <button
                  key={contact.peerUid}
                  type="button"
                  className={`chat-contact-item ${selected ? 'active' : ''} ${hasUnread ? 'has-unread' : ''}`}
                  onClick={() => onSelectPeer(contact.peerUid)}
                  aria-current={selected ? 'true' : undefined}
                >
                  <div className="chat-avatar-wrap">
                    {contact.photo ? (
                      <img src={contact.photo} alt={contact.name} className="avatar avatar-sm" />
                    ) : (
                      <span
                        className={`avatar avatar-sm ${idx % 3 === 2 ? 'avatar-blue' : 'avatar-teal'}`}
                        aria-hidden="true"
                      >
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
                        <span
                          className="chat-contact-time"
                          style={{
                            color: hasUnread ? 'var(--primary)' : undefined,
                            fontWeight: hasUnread ? 700 : 500,
                          }}
                        >
                          {previewTime}
                        </span>
                      )}
                    </div>

                    <div className="flex-between" style={{ gap: '0.4rem', marginTop: '0.25rem' }}>
                      <span
                        className="chat-contact-preview"
                        style={{
                          color: hasUnread ? 'var(--text)' : undefined,
                          fontWeight: hasUnread ? 700 : 400,
                        }}
                      >
                        {previewText}
                      </span>
                      {hasUnread && (
                        <span
                          className="chat-unread-circle"
                          aria-label={`${contact.unreadCount} unread messages`}
                        >
                          {contact.unreadCount > 99 ? '99+' : contact.unreadCount}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}

            {filteredLocked.length > 0 && (
              <div className="chat-locked-section">
                <div className="chat-locked-heading">
                  <Lock size={13} />
                  <span>Messaging Off ({filteredLocked.length})</span>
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
                      <span className="avatar avatar-sm avatar-teal" aria-hidden="true">
                        {getInitials(contact.name)}
                      </span>
                      <div className="chat-contact-body">
                        <div className="flex-between">
                          <span className="chat-contact-name">{contact.name}</span>
                          <Lock size={13} color="#64748b" />
                        </div>
                        <span className="chat-contact-preview">
                          Enable messaging in Family settings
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
