import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  Check,
  CheckCheck,
  Clock,
  ExternalLink,
  History,
  Lock,
  MapPin,
  MessageSquare,
  Pill,
  RefreshCw,
  Send,
  WifiOff,
  X,
} from 'lucide-react';
import { useOptionalCall } from '../../context/CallContext';
import { usePreferences } from '../../context/PreferencesContext';
import { useThrottledCallback } from '../../hooks/useDebounce';
import { AlertBanner } from '../common/AlertBanner';
import { Modal } from '../common/Modal';
import {
  formatMessageTimestamp,
  formatPresenceStatus,
  getMessageTypeLabel,
  groupMessagesByDay,
  MAX_MESSAGE_LENGTH,
} from '../../utils/messageValidation';
import { getProfileTagLabel } from '../../utils/validation';
import { LocationMessageCard } from './LocationMessageCard';
import { LocationShareModal } from './LocationShareModal';
import { MedicineUpdateComposer } from './MedicineUpdateComposer';
import { UnifiedCallButton } from './UnifiedCallButton';

function getInitials(name = 'U') {
  return String(name)
    .split(' ')
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

export const ChatWindow = memo(function ChatWindow({
  currentUid,
  selectedContact,
  messages = [],
  loading = false,
  loadingOlder = false,
  hasMore = false,
  error = '',
  isOnline = true,
  onLoadOlder,
  onSendMessage,
  onRetryMessage,
  onBackMobile,
  onStartCall = null,
}) {
  const { t } = usePreferences();
  const callCtx = useOptionalCall();
  const [draftText, setDraftText] = useState('');
  const [messageType, setMessageType] = useState('text');
  const [medicineContext, setMedicineContext] = useState(null);
  const [showMedHelper, setShowMedHelper] = useState(false);
  const [showLocationModal, setShowLocationModal] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const [isNearBottom, setIsNearBottom] = useState(true);

  const scrollContainerRef = useRef(null);
  const bottomRef = useRef(null);
  const prevMsgCountRef = useRef(0);

  // Throttled scroll listener (150ms) tracks whether the user scrolled up to read
  // history so incoming messages don't jarringly hijack scroll position.
  const handleMessagesScroll = useThrottledCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom <= 96;
    setIsNearBottom((prev) => (prev === nearBottom ? prev : nearBottom));
  }, 150);

  const scrollToLatest = () => {
    setIsNearBottom(true);
    if (typeof bottomRef.current?.scrollIntoView === 'function') {
      bottomRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  };

  // Reset composer when switching conversations
  useEffect(() => {
    setDraftText('');
    setMessageType('text');
    setMedicineContext(null);
    setShowMedHelper(false);
    setShowLocationModal(false);
    setSendError('');
    setIsNearBottom(true);
    prevMsgCountRef.current = 0;
  }, [selectedContact?.peerUid]);

  // Auto-scroll to bottom when new messages arrive if user is already near bottom
  useEffect(() => {
    if (!loadingOlder && messages.length > prevMsgCountRef.current) {
      const lastMsg = messages[messages.length - 1];
      const isOwnNewMessage = lastMsg?.senderId === currentUid;
      if ((isNearBottom || isOwnNewMessage || prevMsgCountRef.current === 0) &&
          typeof bottomRef.current?.scrollIntoView === 'function') {
        bottomRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
      }
    }
    prevMsgCountRef.current = messages.length;
  }, [messages.length, loadingOlder, isNearBottom, currentUid, messages]);

  const groupedDays = useMemo(() => groupMessagesByDay(messages), [messages]);

  if (!selectedContact) {
    return (
      <section className="chat-main chat-empty-pane" aria-label="Chat window">
        <div className="empty-state" style={{ maxWidth: '420px', margin: 'auto' }}>
          <MessageSquare size={34} color="#0f766e" style={{ marginBottom: '0.65rem' }} />
          <h2 style={{ margin: '0 0 0.4rem', fontSize: '1.15rem' }}>
            {t('messages.privateTitle')}
          </h2>
          <p className="text-muted text-sm" style={{ margin: 0 }}>
            {t('messages.privateDesc')}
          </p>
        </div>
      </section>
    );
  }

  const presence = formatPresenceStatus(selectedContact.presence);
  const canMessage = Boolean(selectedContact.canMessage);

  const handleSubmit = async (e) => {
    e?.preventDefault();
    const trimmed = draftText.trim();
    if (!trimmed || sending || !canMessage) return;

    setSendError('');
    setSending(true);
    const payload = {
      text: trimmed,
      messageType,
      medicineContext,
    };
    setDraftText('');
    setMessageType('text');
    setMedicineContext(null);
    setShowMedHelper(false);

    try {
      await onSendMessage(payload);
    } catch (err) {
      setSendError(err.message || 'Could not send message.');
    } finally {
      setSending(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const handleStartCall = (callType) => {
    if (!canMessage) return;
    setSendError('');
    if (onStartCall) {
      onStartCall(callType);
      return;
    }
    callCtx?.startCall({
      peerContact: selectedContact,
      callType,
    });
  };

  const handleConfirmLocationShare = async (locData) => {
    if (!canMessage || !locData) return;
    setSendError('');
    await onSendMessage({
      text: locData.note || '',
      messageType: 'location',
      medicineContext: null,
      location: {
        latitude: locData.latitude,
        longitude: locData.longitude,
        mapsUrl: locData.mapsUrl,
        accuracyMeters: locData.accuracyMeters,
        label: locData.label,
      },
    });
  };

  return (
    <section className="chat-main" aria-label={`Conversation with ${selectedContact.name}`}>
      {/* Header */}
      <header className="chat-header">
        <div className="flex-row" style={{ gap: '0.65rem', minWidth: 0 }}>
          {onBackMobile && (
            <button
              type="button"
              className="btn btn-ghost btn-sm chat-mobile-back"
              onClick={onBackMobile}
              aria-label="Back to conversation list"
            >
              <ArrowLeft size={16} />
            </button>
          )}
          <div className="chat-avatar-wrap">
            {selectedContact.photo ? (
              <img
                src={selectedContact.photo}
                alt={selectedContact.name}
                className="avatar avatar-sm"
              />
            ) : (
              <span className="avatar avatar-sm" aria-hidden="true">
                {getInitials(selectedContact.name)}
              </span>
            )}
            <span
              className={`presence-dot ${presence.isOnline ? 'online' : 'offline'}`}
              title={presence.label}
            />
          </div>

          <div style={{ minWidth: 0 }}>
            <div className="flex-row" style={{ gap: '0.45rem', flexWrap: 'wrap' }}>
              <strong style={{ fontSize: '1rem' }}>{selectedContact.name}</strong>
              <span className="badge badge-info" style={{ fontSize: '0.72rem' }}>
                {getProfileTagLabel(selectedContact.profileTag)}
              </span>
            </div>
            <div className="text-muted" style={{ fontSize: '0.78rem' }}>
              {presence.label}
              {selectedContact.relationship ? ` · ${selectedContact.relationship}` : ''}
            </div>
          </div>
        </div>

        <div className="flex-row" style={{ gap: '0.45rem' }}>
          {selectedContact.outgoingConn && (
            <Link
              to={`/connected/${selectedContact.peerUid}`}
              className="btn btn-secondary btn-sm"
            >
              <ExternalLink size={14} />
              <span>{t('messages.careWorkspace')}</span>
            </Link>
          )}
          <Link to="/connections" className="btn btn-ghost btn-sm">
            {t('messages.permissions')}
          </Link>
        </div>
      </header>

      {/* Network / Error / Permission Banners */}
      {!isOnline && (
        <div style={{ padding: '0.6rem 1rem 0' }}>
          <AlertBanner type="warning">
            <span className="flex-row" style={{ gap: '0.4rem' }}>
              <WifiOff size={15} />
              You appear to be offline. Messages will retry once your connection is restored.
            </span>
          </AlertBanner>
        </div>
      )}

      {(error || sendError) && (
        <div style={{ padding: '0.6rem 1rem 0' }}>
          <AlertBanner type="danger">{error || sendError}</AlertBanner>
        </div>
      )}

      {/* Revoked / Locked Messaging State */}
      {!canMessage ? (
        <div className="chat-messages-scroll" style={{ justifyContent: 'center' }}>
          <div className="empty-state" style={{ maxWidth: '460px', margin: 'auto' }}>
            <Lock size={30} color="#b45309" style={{ marginBottom: '0.6rem' }} />
            <h3 style={{ margin: '0 0 0.4rem' }}>Messaging Permission Not Active</h3>
            <p className="text-muted text-sm" style={{ margin: '0 0 0.85rem' }}>
              Messaging requires an accepted connection with the <strong>Send messages</strong>{' '}
              permission enabled. Historical messages are retained securely and remain locked while
              messaging permission is turned off or revoked.
            </p>
            <Link to="/connections" className="btn btn-primary btn-sm">
              Manage Connection Permissions
            </Link>
          </div>
        </div>
      ) : (
        <>
          {/* Messages List */}
          <div
            className="chat-messages-scroll"
            ref={scrollContainerRef}
            onScroll={handleMessagesScroll}
          >
            {hasMore && (
              <div style={{ textAlign: 'center', marginBottom: '0.75rem' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={onLoadOlder}
                  disabled={loadingOlder}
                >
                  <History size={14} />
                  <span>{loadingOlder ? t('messages.loadingEarlier') : t('messages.loadEarlier')}</span>
                </button>
              </div>
            )}

            {loading ? (
              <div className="text-muted text-sm" style={{ textAlign: 'center', padding: '2rem' }}>
                Loading conversation...
              </div>
            ) : messages.length === 0 ? (
              <div className="empty-state" style={{ margin: 'auto', maxWidth: '400px' }}>
                <MessageSquare size={26} color="#0f766e" style={{ marginBottom: '0.5rem' }} />
                <div style={{ fontWeight: 700, marginBottom: '0.25rem' }}>
                  No messages yet
                </div>
                <p className="text-muted text-sm" style={{ margin: 0 }}>
                  Send a friendly care check-in or use <strong>Medicine Update</strong> to coordinate
                  upcoming reminders with {selectedContact.name}.
                </p>
              </div>
            ) : (
              groupedDays.map((group) => (
                <div key={group.key} className="chat-day-group">
                  <div className="chat-day-divider">
                    <span>{group.label}</span>
                  </div>

                  {group.items.map((msg) => {
                    const isMine = msg.senderId === currentUid;
                    const typeBadge = getMessageTypeLabel(msg.messageType);
                    const deliveryState =
                      msg.deliveryState ||
                      (msg._hasPendingWrites ? 'sending' : msg.read ? 'read' : 'sent');
                    const timeStr = formatMessageTimestamp(
                      msg.createdAt || (msg.clientCreatedAtMs ? new Date(msg.clientCreatedAtMs) : null)
                    );

                    return (
                      <div
                        key={msg.id || msg.messageId}
                        className={`chat-bubble-row ${isMine ? 'mine' : 'theirs'}`}
                      >
                        <div className={`chat-bubble ${isMine ? 'mine' : 'theirs'}`}>
                          {!isMine && (
                            <div className="chat-bubble-sender">
                              {msg.senderName || selectedContact.name}
                            </div>
                          )}

                          {msg.messageType === 'location' && msg.location ? (
                            <LocationMessageCard
                              location={msg.location}
                              text={msg.text}
                              isMine={isMine}
                            />
                          ) : (
                            <>
                              {typeBadge && (
                                <div className={`chat-msg-tag type-${msg.messageType}`}>
                                  <Pill size={12} />
                                  <span>{typeBadge}</span>
                                </div>
                              )}

                              {msg.medicineContext?.medicineName && (
                                <div className="chat-med-context">
                                  <strong>{msg.medicineContext.medicineName}</strong>
                                  {msg.medicineContext.scheduledTime && (
                                    <span> · {msg.medicineContext.scheduledTime}</span>
                                  )}
                                </div>
                              )}

                              <div className="chat-bubble-text">{msg.text}</div>
                            </>
                          )}

                          <div className="chat-bubble-meta">
                            <span>{timeStr}</span>
                            {isMine && (
                              <span className="chat-receipt" aria-label={`Status: ${deliveryState}`}>
                                {deliveryState === 'sending' && (
                                  <>
                                    <Clock size={12} />
                                    <span>Sending</span>
                                  </>
                                )}
                                {deliveryState === 'sent' && (
                                  <>
                                    <Check size={13} />
                                    <span>Sent</span>
                                  </>
                                )}
                                {deliveryState === 'read' && (
                                  <>
                                    <CheckCheck size={13} />
                                    <span>Read</span>
                                  </>
                                )}
                                {deliveryState === 'failed' && (
                                  <>
                                    <AlertCircle size={12} />
                                    <span>Failed</span>
                                  </>
                                )}
                              </span>
                            )}
                          </div>

                          {isMine && deliveryState === 'failed' && (
                            <div className="chat-retry-bar">
                              <span>{msg.errorMessage || 'Message could not be delivered.'}</span>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => onRetryMessage(msg)}
                              >
                                <RefreshCw size={12} />
                                <span>Retry</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))
            )}
            <div ref={bottomRef} />
          </div>

          {!isNearBottom && messages.length > 0 && (
            <div style={{ display: 'flex', justifyContent: 'center', padding: '0.25rem 0' }}>
              <button
                type="button"
                className="btn btn-secondary btn-xs"
                onClick={scrollToLatest}
                aria-label="Scroll to latest messages"
              >
                <ArrowDown size={13} />
                <span>{t('messages.latestMessages')}</span>
              </button>
            </div>
          )}

          {/* Medicine Update Modal — always centered and fully visible on every screen */}
          <Modal
            open={showMedHelper}
            title="Attach Medicine Care Update"
            onClose={() => setShowMedHelper(false)}
          >
            <MedicineUpdateComposer
              currentUid={currentUid}
              selectedContact={selectedContact}
              onApply={({ messageType: nextType, text, medicineContext: nextCtx }) => {
                setMessageType(nextType);
                setDraftText(text);
                setMedicineContext(nextCtx);
                setShowMedHelper(false);
              }}
              onClose={() => setShowMedHelper(false)}
            />
          </Modal>

          {/* One-Time Google Maps Location Share Modal */}
          <LocationShareModal
            open={showLocationModal}
            peerName={selectedContact.name}
            onClose={() => setShowLocationModal(false)}
            onConfirmShare={handleConfirmLocationShare}
          />

          {/* Composer */}
          <form className="chat-composer" onSubmit={handleSubmit}>
            {(messageType !== 'text' || medicineContext) && (
              <div className="chat-attached-chip">
                <span className="flex-row" style={{ gap: '0.35rem' }}>
                  <Pill size={13} />
                  <strong>{getMessageTypeLabel(messageType) || 'Care Update'}</strong>
                  {medicineContext?.medicineName && (
                    <span>— {medicineContext.medicineName}</span>
                  )}
                </span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    setMessageType('text');
                    setMedicineContext(null);
                  }}
                  aria-label="Remove medicine update tag"
                >
                  <X size={13} />
                </button>
              </div>
            )}

            <div className="chat-composer-row">
              <button
                type="button"
                className={`btn btn-secondary chat-composer-icon-btn ${showLocationModal ? 'active' : ''}`}
                onClick={() => setShowLocationModal(true)}
                disabled={sending}
                title={t('location.shareButtonTitle')}
                aria-label={t('location.shareButtonLabel')}
              >
                <MapPin size={17} />
              </button>

              <button
                type="button"
                className={`btn btn-secondary btn-sm chat-med-btn ${showMedHelper ? 'active' : ''}`}
                onClick={() => setShowMedHelper((v) => !v)}
                title="Compose a medicine reminder or schedule update"
                aria-label="Compose a medicine reminder or schedule update"
                aria-expanded={showMedHelper}
              >
                <Pill size={15} />
                <span className="chat-hide-xs">Medicine Update</span>
              </button>

              <textarea
                className="input chat-textarea"
                rows={1}
                maxLength={MAX_MESSAGE_LENGTH}
                placeholder={`Write a message to ${selectedContact.name}... (Enter to send)`}
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                onKeyDown={handleKeyDown}
                aria-label="Message input"
                disabled={sending}
              />

              <UnifiedCallButton
                disabled={sending || !isOnline}
                peerName={selectedContact.name}
                onSelectVoiceCall={() => handleStartCall('voice')}
                onSelectVideoCall={() => handleStartCall('video')}
              />

              <button
                type="submit"
                className="btn btn-primary chat-send-btn"
                disabled={!draftText.trim() || sending}
                aria-label="Send message"
              >
                <Send size={15} />
                <span className="chat-hide-xs">Send</span>
              </button>
            </div>

            <div className="flex-between text-muted" style={{ fontSize: '0.73rem', marginTop: '0.3rem' }}>
              <span>Press Enter to send · Shift+Enter for new line</span>
              <span>
                {draftText.length} / {MAX_MESSAGE_LENGTH}
              </span>
            </div>
          </form>
        </>
      )}
    </section>
  );
});
