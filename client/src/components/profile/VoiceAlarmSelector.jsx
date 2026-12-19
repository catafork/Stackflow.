import { useContext, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Play, Square, Volume2, VolumeX } from 'lucide-react';
import { AuthContext } from '../../context/AuthContext';
import { usePreferences } from '../../context/PreferencesContext';
import { saveReminderPreferences } from '../../services/reminderService';
import {
  ALARM_VOICE_OPTIONS,
  playAlarmVoice,
  resolveAlarmVoice,
  stopAlarmVoice,
} from '../../utils/alarmAudio';

/**
 * Clean, user-friendly Voice Alarm picker with instant Preview/Stop for all 4 voices
 * (default: Nepali Female). Persists immediately to PreferencesContext (`userSettings` +
 * `localStorage`) and mirrors into `reminderPreferences` when signed in.
 */
export function VoiceAlarmSelector({ compact = false }) {
  const authCtx = useContext(AuthContext);
  const firebaseUser = authCtx?.firebaseUser || null;
  const {
    t,
    language,
    voiceAlarmEnabled,
    alarmVoice,
    updateSettings,
  } = usePreferences();

  const [playingId, setPlayingId] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [saving, setSaving] = useState(false);
  const statusTimerRef = useRef(null);

  const selectedVoice = resolveAlarmVoice(alarmVoice);

  useEffect(() => {
    return () => {
      stopAlarmVoice();
      clearTimeout(statusTimerRef.current);
    };
  }, []);

  const flashStatus = (msg) => {
    setStatusMsg(msg);
    clearTimeout(statusTimerRef.current);
    statusTimerRef.current = setTimeout(() => setStatusMsg(''), 2500);
  };

  const syncVoicePrefs = async (patch, successText) => {
    setSaving(true);
    setErrorMsg('');
    try {
      await updateSettings(patch);
      if (firebaseUser?.uid) {
        saveReminderPreferences(firebaseUser.uid, {
          voiceAlarmEnabled:
            patch.voiceAlarmEnabled !== undefined
              ? patch.voiceAlarmEnabled
              : voiceAlarmEnabled,
          alarmVoice: patch.alarmVoice || alarmVoice,
        }).catch(() => {});
      }
      if (successText) flashStatus(successText);
    } catch {
      setErrorMsg(t('voice.saveError'));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleEnabled = () => {
    const next = !voiceAlarmEnabled;
    if (!next) {
      stopAlarmVoice();
      setPlayingId('');
    }
    syncVoicePrefs(
      { voiceAlarmEnabled: next },
      next ? t('voice.enabledMsg') : t('voice.disabledMsg')
    );
  };

  const handleSelectVoice = (voice) => {
    if (voice.id === selectedVoice.id && voiceAlarmEnabled) return;
    const displayName = language === 'ne' ? voice.nativeLabel : voice.label;
    syncVoicePrefs(
      { alarmVoice: voice.id, voiceAlarmEnabled: true },
      t('voice.selectedMsg', { voice: displayName })
    );
  };

  const handlePreview = async (e, voice) => {
    e.stopPropagation();
    setErrorMsg('');

    if (playingId === voice.id) {
      stopAlarmVoice();
      setPlayingId('');
      return;
    }

    setPlayingId(voice.id);
    const res = await playAlarmVoice(voice.id, {
      volume: 0.9,
      onEnded: () => {
        setPlayingId((curr) => (curr === voice.id ? '' : curr));
      },
      onError: () => {
        setPlayingId((curr) => (curr === voice.id ? '' : curr));
        setErrorMsg(t('voice.previewError'));
      },
    });

    if (!res.ok) {
      setPlayingId('');
      setErrorMsg(t('voice.previewError'));
    }
  };

  return (
    <section
      className={compact ? 'form-stack' : 'card voice-alarm-card mb-2'}
      aria-label={t('voice.title')}
    >
      <div className="flex-between" style={{ gap: '0.75rem', flexWrap: 'wrap' }}>
        <div className="flex-row" style={{ gap: '0.65rem', minWidth: 0 }}>
          <span className="voice-alarm-icon" aria-hidden="true">
            {voiceAlarmEnabled ? <Volume2 size={20} /> : <VolumeX size={20} />}
          </span>
          <div style={{ minWidth: 0 }}>
            <div className="flex-row" style={{ gap: '0.45rem', flexWrap: 'wrap' }}>
              <h2 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 800 }}>
                {t('voice.title')}
              </h2>
              <span className={`badge ${voiceAlarmEnabled ? 'badge-success' : 'badge-neutral'}`}>
                {voiceAlarmEnabled
                  ? language === 'ne'
                    ? selectedVoice.nativeLabel
                    : selectedVoice.label
                  : t('voice.off')}
              </span>
            </div>
            <p className="text-muted text-sm" style={{ margin: '0.18rem 0 0' }}>
              {t('voice.subtitle')}
            </p>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={voiceAlarmEnabled}
          aria-label={t('voice.toggleLabel')}
          disabled={saving}
          onClick={handleToggleEnabled}
          className={`toggle-switch ${voiceAlarmEnabled ? 'on' : ''}`}
        >
          <span className="toggle-thumb" />
        </button>
      </div>

      {statusMsg && (
        <div className="voice-status-note" role="status">
          <CheckCircle2 size={14} />
          <span>{statusMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div className="text-sm" style={{ color: 'var(--danger)', marginTop: '0.45rem' }} role="alert">
          {errorMsg}
        </div>
      )}

      <div
        className="voice-grid"
        role="radiogroup"
        aria-label={t('voice.chooseLabel')}
        style={{ opacity: voiceAlarmEnabled ? 1 : 0.6 }}
      >
        {ALARM_VOICE_OPTIONS.map((voice) => {
          const isSelected = selectedVoice.id === voice.id;
          const isPlaying = playingId === voice.id;
          const primaryName = language === 'ne' ? voice.nativeLabel : voice.label;
          const secondaryName = language === 'ne' ? voice.label : voice.nativeLabel;

          return (
            <div
              key={voice.id}
              role="radio"
              tabIndex={0}
              aria-checked={isSelected}
              className={`voice-option-card ${isSelected ? 'selected' : ''} ${isPlaying ? 'playing' : ''}`}
              onClick={() => handleSelectVoice(voice)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handleSelectVoice(voice);
                }
              }}
            >
              <div className="voice-option-top">
                <div style={{ minWidth: 0 }}>
                  <div className="flex-row" style={{ gap: '0.35rem', flexWrap: 'wrap' }}>
                    <strong className="voice-option-title">{primaryName}</strong>
                    {voice.isDefault && (
                      <span className="badge badge-info" style={{ fontSize: '0.68rem' }}>
                        {t('voice.defaultBadge')}
                      </span>
                    )}
                  </div>
                  <div className="text-muted text-sm" style={{ fontSize: '0.78rem' }}>
                    {secondaryName}
                  </div>
                </div>
                {isSelected && (
                  <CheckCircle2
                    size={18}
                    color="var(--primary)"
                    style={{ flexShrink: 0 }}
                    aria-hidden="true"
                  />
                )}
              </div>

              <div className="voice-option-actions">
                <button
                  type="button"
                  className={`btn btn-xs ${isPlaying ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={(e) => handlePreview(e, voice)}
                  aria-label={`${isPlaying ? t('voice.stop') : t('voice.preview')} ${primaryName}`}
                >
                  {isPlaying ? <Square size={12} /> : <Play size={12} />}
                  <span>{isPlaying ? t('voice.stop') : t('voice.preview')}</span>
                </button>

                {isSelected ? (
                  <span className="voice-selected-label">{t('voice.selected')}</span>
                ) : (
                  <span className="text-muted" style={{ fontSize: '0.76rem', fontWeight: 600 }}>
                    {t('voice.tapToSelect')}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
