import { useEffect, useRef, useState } from 'react';
import {
  AlarmClock,
  BellRing,
  CheckCircle2,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { usePreferences } from '../../context/PreferencesContext';
import { useAuth } from '../../hooks/useAuth';
import { useReminders } from '../../hooks/useReminders';
import {
  createNotificationRecord,
  showBrowserReminderNotification,
  subscribeToForegroundFcmMessages,
} from '../../services/notificationService';
import {
  playAlarmTone,
  playAlarmVoice,
  resolveAlarmVoice,
  startAlarmVoiceRing,
  stopAlarmVoiceRing,
  triggerVibration,
} from '../../utils/alarmAudio';
import { formatTime12Hour } from '../../utils/medicineValidation';
import {
  formatReminderClockTime,
  SNOOZE_DURATION_OPTIONS,
  toMillisSafe,
} from '../../utils/reminderEngine';
import { AlertBanner } from '../common/AlertBanner';

/**
 * Global Medicine Alarm Interface mounted inside the authenticated shell.
 * Activates whenever one or more of the logged-in user's reminders become Due
 * (or return from a snooze), never auto-marking any medicine as Taken.
 */
export function MedicineAlarmOverlay() {
  const { firebaseUser, userProfile } = useAuth();
  const { t, language, voiceAlarmEnabled, alarmVoice } = usePreferences();
  const navigate = useNavigate();

  const isEligible =
    Boolean(firebaseUser?.uid) &&
    Boolean(userProfile) &&
    Boolean(firebaseUser?.emailVerified) &&
    userProfile?.accountStatus !== 'suspended';

  const {
    allDueForAlarm,
    medicineMap,
    scheduleMap,
    preferences,
    busyReminderIds,
    handleTaken,
    handleSkipped,
    handleSnooze,
  } = useReminders({
    targetUserId: isEligible ? firebaseUser.uid : null,
    canView: isEligible,
    canSync: isEligible,
    canRecord: isEligible,
  });

  const [dismissedKeys, setDismissedKeys] = useState(() => new Set());
  const [mutedSession, setMutedSession] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [selectedSnooze, setSelectedSnooze] = useState(10);
  const [feedback, setFeedback] = useState('');
  const [actionError, setActionError] = useState('');

  const alertedKeysRef = useRef(new Set());
  const selectedVoiceMeta = resolveAlarmVoice(alarmVoice);

  useEffect(() => {
    setSelectedSnooze(preferences.snoozeDurationMinutes || 10);
  }, [preferences.snoozeDurationMinutes]);

  // Ensure voice alarm stops cleanly on unmount
  useEffect(() => () => stopAlarmVoiceRing(), []);

  // Listen for foreground FCM messages when web push is active
  useEffect(() => {
    if (!isEligible) return undefined;
    let unsub = () => {};
    subscribeToForegroundFcmMessages((payload) => {
      if (preferences.soundEnabled && !mutedSession) {
        const vol = (preferences.soundVolume ?? 80) / 100;
        if (voiceAlarmEnabled) {
          playAlarmVoice(alarmVoice, { volume: vol }).catch(() => {});
        } else {
          playAlarmTone(preferences.soundTone, { volume: vol });
        }
      }
      if (preferences.vibrationEnabled && !mutedSession) {
        triggerVibration();
      }
      if (preferences.notificationsEnabled && payload?.notification?.title) {
        showBrowserReminderNotification({
          title: payload.notification.title,
          body: payload.notification.body || 'Time to take your scheduled medicine.',
          tag: payload.data?.reminderId || 'medi-alarm-fcm',
          onClick: () => navigate('/reminders'),
        });
      }
    })
      .then((fn) => {
        unsub = fn;
      })
      .catch(() => {});
    return () => unsub();
  }, [
    isEligible,
    preferences.soundEnabled,
    preferences.soundTone,
    preferences.soundVolume,
    preferences.vibrationEnabled,
    preferences.notificationsEnabled,
    voiceAlarmEnabled,
    alarmVoice,
    mutedSession,
    navigate,
  ]);

  const activeAlarmReminders = allDueForAlarm.filter((rem) => {
    const key = `${rem.docId || rem.reminderId}_${rem.snoozeCount || 0}`;
    return !dismissedKeys.has(key);
  });

  // Stop ringing immediately if all alarms were cleared or muted
  useEffect(() => {
    if (!isEligible || activeAlarmReminders.length === 0 || mutedSession) {
      stopAlarmVoiceRing();
      setAutoplayBlocked(false);
    }
  }, [isEligible, activeAlarmReminders.length, mutedSession]);

  // Trigger voice alarm (default Nepali-Female.wav), browser notification, AND in-app
  // Notification Bell entry once per scheduled date/time (and again after snooze ends).
  useEffect(() => {
    if (!isEligible || activeAlarmReminders.length === 0) return;

    let newlyTriggered = false;
    for (const rem of activeAlarmReminders) {
      const remId = rem.docId || rem.reminderId;
      const snoozeIdx = rem.snoozeCount || 0;
      const key = `${remId}_${snoozeIdx}`;
      if (alertedKeysRef.current.has(key)) continue;
      alertedKeysRef.current.add(key);
      newlyTriggered = true;

      const med = medicineMap[rem.medicineId];
      const medName = med?.medicineName || 'Scheduled Medicine';
      const timeLabel = formatTime12Hour(rem.scheduledTime);
      const detailBody = `${med?.strength ? `${med.strength} · ` : ''}${
        med?.dosageInstructions || 'Time to take your scheduled medicine.'
      } (${timeLabel})`;

      if (preferences.notificationsEnabled && preferences.notifyOnDue) {
        showBrowserReminderNotification({
          title: `Medicine Due: ${medName}`,
          body: detailBody,
          tag: key,
          onClick: () => navigate('/reminders'),
        });

        // Persist in-app Notification Bell popover alert (deduplicated per date/time/snooze)
        createNotificationRecord({
          recipientId: rem.userId || firebaseUser.uid,
          actorId: firebaseUser.uid,
          title: snoozeIdx > 0 ? `Snoozed Reminder Due: ${medName}` : `Medicine Due: ${medName}`,
          message: detailBody,
          category: 'medicine',
          eventType: snoozeIdx > 0 ? 'reminder_snoozed' : 'reminder_due',
          actionUrl: '/reminders',
          entityRef: { type: 'reminder', id: remId, medicineId: rem.medicineId },
          dedupeKey: `due_${remId}_s${snoozeIdx}`,
        }).catch(() => {});
      }
    }

    if (newlyTriggered && preferences.soundEnabled && !mutedSession) {
      const vol = (preferences.soundVolume ?? 80) / 100;
      if (voiceAlarmEnabled) {
        startAlarmVoiceRing(alarmVoice, {
          volume: vol,
          fallbackTone: preferences.soundTone,
        })
          .then((res) => {
            if (res?.blocked) setAutoplayBlocked(true);
            else setAutoplayBlocked(false);
          })
          .catch(() => {});
      } else {
        playAlarmTone(preferences.soundTone, { volume: vol });
      }
    }
    if (newlyTriggered && preferences.vibrationEnabled && !mutedSession) {
      triggerVibration();
    }
  }, [
    isEligible,
    firebaseUser?.uid,
    activeAlarmReminders,
    medicineMap,
    preferences.notificationsEnabled,
    preferences.notifyOnDue,
    preferences.soundEnabled,
    preferences.soundTone,
    preferences.soundVolume,
    preferences.vibrationEnabled,
    voiceAlarmEnabled,
    alarmVoice,
    mutedSession,
    navigate,
  ]);

  if (!isEligible || activeAlarmReminders.length === 0) {
    return null;
  }

  const handleConfirmTaken = async (rem) => {
    stopAlarmVoiceRing();
    setActionError('');
    setFeedback('');
    try {
      await handleTaken(rem);
      const med = medicineMap[rem.medicineId];
      setFeedback(`Recorded ${med?.medicineName || 'medicine'} as Taken.`);
    } catch (err) {
      setActionError(err.message || 'Could not mark medicine as Taken.');
    }
  };

  const handleConfirmSkipped = async (rem) => {
    stopAlarmVoiceRing();
    setActionError('');
    setFeedback('');
    try {
      await handleSkipped(rem, '');
      const med = medicineMap[rem.medicineId];
      setFeedback(`Recorded ${med?.medicineName || 'medicine'} as Skipped.`);
    } catch (err) {
      setActionError(err.message || 'Could not mark medicine as Skipped.');
    }
  };

  const handleConfirmSnooze = async (rem) => {
    stopAlarmVoiceRing();
    setActionError('');
    setFeedback('');
    try {
      const updated = await handleSnooze(rem, selectedSnooze);
      if (updated) {
        const med = medicineMap[rem.medicineId];
        const nextClock = formatReminderClockTime(
          toMillisSafe(updated.snoozedUntil),
          rem.timezone || preferences.timezone
        );
        setFeedback(`Snoozed ${med?.medicineName || 'medicine'} until ${nextClock}.`);
      }
    } catch (err) {
      setActionError(err.message || 'Could not snooze reminder.');
    }
  };

  const handleDismissOverlay = () => {
    stopAlarmVoiceRing();
    setDismissedKeys((prev) => {
      const next = new Set(prev);
      for (const rem of activeAlarmReminders) {
        next.add(`${rem.docId || rem.reminderId}_${rem.snoozeCount || 0}`);
      }
      return next;
    });
  };

  const handleReplayVoice = () => {
    setMutedSession(false);
    setAutoplayBlocked(false);
    playAlarmVoice(alarmVoice, {
      volume: (preferences.soundVolume ?? 80) / 100,
    }).catch(() => {});
  };

  return (
    <div
      className="modal-backdrop"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="medicine-alarm-title"
    >
      <div className="alarm-modal-card">
        <div className="alarm-header">
          <div className="flex-row" style={{ gap: '0.75rem' }}>
            <span className="alarm-icon-circle" aria-hidden="true">
              <BellRing size={24} />
            </span>
            <div>
              <h2 id="medicine-alarm-title" style={{ margin: 0, fontSize: '1.25rem' }}>
                {t('reminders.alarmDueTitle', { count: activeAlarmReminders.length })}
              </h2>
              <p className="text-muted text-sm" style={{ margin: '0.15rem 0 0' }}>
                {t('reminders.alarmDueSubtitle')}
              </p>
            </div>
          </div>

          <div className="flex-row" style={{ gap: '0.35rem' }}>
            {voiceAlarmEnabled && (
              <button
                type="button"
                className={`btn btn-sm ${autoplayBlocked ? 'btn-primary' : 'btn-secondary'}`}
                onClick={handleReplayVoice}
                title={
                  language === 'ne'
                    ? selectedVoiceMeta.nativeLabel
                    : selectedVoiceMeta.label
                }
              >
                <Volume2 size={15} />
                <span>{t('voice.playVoice')}</span>
              </button>
            )}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setMutedSession((m) => {
                  const next = !m;
                  if (next) stopAlarmVoiceRing();
                  return next;
                });
              }}
              aria-label={mutedSession ? 'Unmute alarm sound' : 'Mute alarm sound'}
            >
              {mutedSession ? <VolumeX size={16} /> : <Volume2 size={16} />}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={handleDismissOverlay}
              aria-label="Hide alarm popup (keeps reminder Due)"
              title="Hide popup temporarily (does not mark medicine Taken)"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {actionError && (
          <div className="mb-2">
            <AlertBanner type="danger">{actionError}</AlertBanner>
          </div>
        )}
        {feedback && (
          <div className="mb-2">
            <AlertBanner type="success">{feedback}</AlertBanner>
          </div>
        )}

        <div className="form-stack">
          {activeAlarmReminders.map((rem) => {
            const id = rem.docId || rem.reminderId;
            const med = medicineMap[rem.medicineId];
            const sch = scheduleMap[rem.scheduleId];
            const busy = busyReminderIds.has(id);
            const snoozeCount = Number(rem.snoozeCount || 0);
            const maxSnooze = preferences.maxSnoozeAttempts;
            const canSnooze = snoozeCount < maxSnooze;

            return (
              <div key={id} className="alarm-dose-box">
                <div className="flex-between">
                  <div>
                    <strong style={{ fontSize: '1.12rem' }}>
                      {med?.medicineName || 'Scheduled Medicine'}
                      {med?.strength ? ` (${med.strength})` : ''}
                    </strong>
                    <div className="text-sm mt-1">
                      {sch?.dosageInstructions || med?.dosageInstructions || 'Take as prescribed'}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <strong>{formatTime12Hour(rem.scheduledTime)}</strong>
                    <div className="text-muted text-sm">{rem.timezone}</div>
                  </div>
                </div>

                {(sch?.instructions || med?.specialInstructions) && (
                  <div className="text-muted text-sm">
                    Instructions: {sch?.instructions || med?.specialInstructions}
                  </div>
                )}

                <div className="flex-row" style={{ marginTop: '0.35rem' }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busy}
                    onClick={() => handleConfirmTaken(rem)}
                  >
                    <CheckCircle2 size={18} />
                    <span>{busy ? t('common.saving') : t('reminders.taken')}</span>
                  </button>

                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={busy}
                    onClick={() => handleConfirmSkipped(rem)}
                  >
                    <SkipForward size={18} />
                    <span>{t('reminders.skipped')}</span>
                  </button>

                  {canSnooze ? (
                    <div className="flex-row" style={{ gap: '0.35rem' }}>
                      <select
                        aria-label="Snooze duration"
                        className="select"
                        style={{ width: 'auto', minHeight: '42px' }}
                        value={selectedSnooze}
                        onChange={(e) => setSelectedSnooze(Number(e.target.value))}
                        disabled={busy}
                      >
                        {SNOOZE_DURATION_OPTIONS.map((m) => (
                          <option key={m} value={m}>
                            {m} min
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={busy}
                        onClick={() => handleConfirmSnooze(rem)}
                      >
                        <AlarmClock size={18} />
                        <span>{t('reminders.snooze')}</span>
                      </button>
                    </div>
                  ) : (
                    <span className="badge badge-warning">
                      Max snoozes ({maxSnooze}) reached
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex-between mt-2" style={{ paddingTop: '0.75rem', borderTop: '1px solid var(--border-subtle)' }}>
          <span className="text-muted text-sm">
            {t('reminders.closingDisclaimer')}
          </span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              handleDismissOverlay();
              navigate('/reminders');
            }}
          >
            {t('reminders.openDashboard')}
          </button>
        </div>
      </div>
    </div>
  );
}
