import { useEffect, useMemo, useState } from 'react';
import {
  Loader2,
  MessageSquare,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOff,
  PhoneOutgoing,
  ShieldCheck,
  Trash2,
  Video,
} from 'lucide-react';
import { useCall } from '../../context/CallContext';
import { usePreferences } from '../../context/PreferencesContext';
import { hideCallFromHistory, subscribeToCallHistory } from '../../services/callService';
import {
  computeCallDurationSeconds,
  formatCallDuration,
  getCallStatusDisplayLabel,
  toCallMillis,
} from '../../utils/callValidation';
import { AlertBanner } from '../common/AlertBanner';

function formatCallTimestamp(value) {
  const ms = toCallMillis(value);
  if (!ms) return '';
  try {
    return new Date(ms).toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function CallHistoryPanel({
  currentUid,
  authorizedContacts = [],
  onOpenChatWithPeer,
}) {
  const { t } = usePreferences();
  const { startCall } = useCall();
  const [calls, setCalls] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all'); // 'all' | 'incoming' | 'outgoing' | 'missed'
  const [removingId, setRemovingId] = useState('');

  useEffect(() => {
    if (!currentUid) {
      setCalls([]);
      setLoading(false);
      return undefined;
    }

    setLoading(true);
    setError('');
    const unsub = subscribeToCallHistory(
      currentUid,
      (items) => {
        setCalls(items);
        setLoading(false);
      },
      (err) => {
        setError(
          err?.code === 'permission-denied'
            ? 'Call history requires publishing the updated firestore.rules.'
            : err?.message || 'Unable to load call history.'
        );
        setLoading(false);
      }
    );

    return () => unsub();
  }, [currentUid]);

  const authorizedMap = useMemo(() => {
    const map = {};
    for (const c of authorizedContacts) {
      map[c.peerUid] = c;
    }
    return map;
  }, [authorizedContacts]);

  const filteredCalls = useMemo(() => {
    return calls.filter((call) => {
      const isOutgoing = call.callerId === currentUid;
      if (filter === 'outgoing') return isOutgoing;
      if (filter === 'incoming') return !isOutgoing && call.status !== 'missed';
      if (filter === 'missed') {
        return call.status === 'missed' || call.status === 'rejected' || call.status === 'cancelled';
      }
      return true;
    });
  }, [calls, currentUid, filter]);

  const handleRemove = async (callId) => {
    if (!callId || !currentUid) return;
    setRemovingId(callId);
    try {
      await hideCallFromHistory(callId, currentUid);
    } catch (err) {
      setError(err?.message || 'Could not remove call from history.');
    } finally {
      setRemovingId('');
    }
  };

  return (
    <div className="card call-history-card">
      <div className="call-history-header">
        <div>
          <h2 className="section-title" style={{ marginBottom: '0.2rem' }}>
            {t('calls.callHistory')}
          </h2>
          <p className="text-muted text-sm" style={{ margin: 0 }}>
            <ShieldCheck
              size={14}
              style={{ verticalAlign: 'middle', marginRight: '0.35rem' }}
            />
            {t('calls.noRecordingsNote')}
          </p>
        </div>

        <div className="call-history-filters" role="tablist" aria-label={t('calls.callHistory')}>
          {[
            { id: 'all', label: t('calls.filterAll') },
            { id: 'incoming', label: t('calls.filterIncoming') },
            { id: 'outgoing', label: t('calls.filterOutgoing') },
            { id: 'missed', label: t('calls.filterMissed') },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={filter === tab.id}
              className={`call-filter-chip ${filter === tab.id ? 'active' : ''}`}
              onClick={() => setFilter(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="mb-2">
          <AlertBanner type="danger">{error}</AlertBanner>
        </div>
      )}

      {loading ? (
        <div className="location-modal-loading" style={{ padding: '2rem 0' }}>
          <Loader2 size={24} className="spin" />
          <span className="text-muted text-sm">{t('common.loading')}</span>
        </div>
      ) : filteredCalls.length === 0 ? (
        <div className="call-history-empty">
          <Phone size={28} />
          <p>{t('calls.noHistory')}</p>
          <span className="text-muted text-sm">{t('calls.noHistoryHint')}</span>
        </div>
      ) : (
        <ul className="call-history-list">
          {filteredCalls.map((call) => {
            const callId = call.callId || call.id;
            const isOutgoing = call.callerId === currentUid;
            const peerUid = isOutgoing ? call.receiverId : call.callerId;
            const peerName = isOutgoing
              ? call.receiverName || 'Connected User'
              : call.callerName || 'Connected User';
            const peerPhoto = isOutgoing ? call.receiverPhoto : call.callerPhoto;
            const isVideo = call.callType === 'video';
            const duration = computeCallDurationSeconds(call);
            const peerContact = authorizedMap[peerUid] || null;
            const isMissedOrFailed =
              call.status === 'missed' || call.status === 'rejected' || call.status === 'failed';

            let DirectionIcon = isOutgoing ? PhoneOutgoing : PhoneIncoming;
            if (call.status === 'missed') DirectionIcon = PhoneMissed;
            if (call.status === 'rejected' || call.status === 'failed') DirectionIcon = PhoneOff;

            return (
              <li key={callId} className="call-history-item">
                <div className="call-history-left">
                  <div className="chat-avatar">
                    {peerPhoto ? (
                      <img src={peerPhoto} alt={peerName} />
                    ) : (
                      peerName.charAt(0).toUpperCase()
                    )}
                  </div>

                  <div className="call-history-meta">
                    <div className="call-history-title-row">
                      <strong>{peerName}</strong>
                      <span className="call-type-pill">
                        {isVideo ? <Video size={12} /> : <Phone size={12} />}
                        {isVideo ? t('calls.videoCallLabel') : t('calls.voiceCallLabel')}
                      </span>
                    </div>

                    <div className="call-history-subrow">
                      <span
                        className={`call-direction-badge ${isMissedOrFailed ? 'is-missed' : ''}`}
                      >
                        <DirectionIcon size={13} />
                        {isOutgoing ? t('calls.outgoing') : t('calls.incoming')} ·{' '}
                        {getCallStatusDisplayLabel(call.status)}
                      </span>
                      <span className="text-muted text-xs">
                        {formatCallTimestamp(call.createdAt || call.createdAtMs)}
                      </span>
                      {duration > 0 && (
                        <span className="call-duration-chip">{formatCallDuration(duration)}</span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="call-history-actions">
                  {peerContact && (
                    <>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() =>
                          startCall({
                            peerContact,
                            callType: isVideo ? 'video' : 'voice',
                          })
                        }
                        title={t('calls.callBack')}
                      >
                        {isVideo ? <Video size={14} /> : <Phone size={14} />}
                        <span>{t('calls.callBack')}</span>
                      </button>

                      {onOpenChatWithPeer && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => onOpenChatWithPeer(peerUid)}
                          title={t('calls.openChat')}
                          aria-label={t('calls.openChat')}
                        >
                          <MessageSquare size={14} />
                        </button>
                      )}
                    </>
                  )}

                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={removingId === callId}
                    onClick={() => handleRemove(callId)}
                    title={t('calls.removeFromHistory')}
                    aria-label={t('calls.removeFromHistory')}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
