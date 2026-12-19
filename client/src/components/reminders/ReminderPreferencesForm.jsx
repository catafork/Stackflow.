import { useEffect, useState } from 'react';
import { Bell, Globe, Save, Trash2, Volume2 } from 'lucide-react';
import {
  getBrowserNotificationStatus,
  hasFcmVapidKey,
  listUserNotificationTokens,
  registerFcmDeviceToken,
  removeNotificationToken,
} from '../../services/notificationService';
import { playAlarmTone } from '../../utils/alarmAudio';
import { COMMON_TIMEZONES, getBrowserTimezone } from '../../utils/medicineValidation';
import {
  MISSED_WINDOW_OPTIONS,
  SNOOZE_DURATION_OPTIONS,
  SOUND_TONE_OPTIONS,
} from '../../utils/reminderEngine';
import { AlertBanner } from '../common/AlertBanner';

export function ReminderPreferencesForm({
  userId,
  preferences,
  onSave,
}) {
  const [form, setForm] = useState(preferences);
  const [tokens, setTokens] = useState([]);
  const [browserStatus, setBrowserStatus] = useState(() => getBrowserNotificationStatus());
  const [saving, setSaving] = useState(false);
  const [registeringPush, setRegisteringPush] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    setForm(preferences);
  }, [preferences]);

  useEffect(() => {
    if (!userId) return;
    listUserNotificationTokens(userId)
      .then(setTokens)
      .catch(() => {});
  }, [userId]);

  const timezones = COMMON_TIMEZONES.includes(form.timezone)
    ? COMMON_TIMEZONES
    : [form.timezone, ...COMMON_TIMEZONES];

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setForm((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : ['snoozeDurationMinutes', 'maxSnoozeAttempts', 'missedWindowMinutes'].includes(name) ? Number(value) : value,
    }));
  };

  const handleEnableBrowserPush = async () => {
    setError('');
    setNotice('');
    setRegisteringPush(true);
    try {
      const result = await registerFcmDeviceToken(userId);
      setBrowserStatus(getBrowserNotificationStatus());
      const updatedPrefs = {
        ...form,
        notificationsEnabled: true,
        webPushEnabled: result.mode === 'fcm_registered',
      };
      setForm(updatedPrefs);
      await onSave(updatedPrefs);
      if (result.tokenId) {
        const refreshed = await listUserNotificationTokens(userId);
        setTokens(refreshed);
      }
      setNotice(result.message);
    } catch (err) {
      setBrowserStatus(getBrowserNotificationStatus());
      setError(err.message || 'Could not enable browser notifications.');
    } finally {
      setRegisteringPush(false);
    }
  };

  const handleRemoveToken = async (tokenId) => {
    setError('');
    try {
      await removeNotificationToken(tokenId);
      setTokens((prev) => prev.filter((t) => t.id !== tokenId));
      setNotice('Removed notification device token.');
    } catch (err) {
      setError(err.message || 'Could not remove device token.');
    }
  };

  const handleTestSound = async () => {
    const played = await playAlarmTone(form.soundTone);
    if (!played) {
      setNotice('Silent tone selected or browser audio is muted.');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setSaving(true);
    try {
      await onSave(form);
      setNotice('Reminder preferences saved and synchronized across your devices.');
    } catch (err) {
      setError(err.message || 'Unable to save reminder preferences.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="form-stack">
      {error && <AlertBanner type="danger">{error}</AlertBanner>}
      {notice && <AlertBanner type="success">{notice}</AlertBanner>}

      <form className="card form-stack" onSubmit={handleSubmit}>
        <div className="card-top">
          <div>
            <h2 className="card-title">Reminder &amp; Alarm Preferences</h2>
            <p className="card-subtitle">
              Saved in Cloud Firestore and synchronized automatically across all your signed-in
              devices.
            </p>
          </div>
          <Bell size={22} color="var(--primary)" />
        </div>

        {/* Notifications & Web Push */}
        <div className="section-subcard form-stack">
          <div className="flex-between">
            <label className="checkbox-label">
              <input
                type="checkbox"
                name="notificationsEnabled"
                checked={form.notificationsEnabled}
                onChange={handleChange}
              />
              <span>
                <strong>Enable Medicine Reminder Notifications</strong>
              </span>
            </label>
            <span className={`badge ${browserStatus.permission === 'granted' ? 'badge-success' : 'badge-neutral'}`}>
              Browser: {browserStatus.permission}
            </span>
          </div>

          <div className="flex-row">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleEnableBrowserPush}
              disabled={registeringPush || !browserStatus.supported}
            >
              <Bell size={15} />
              <span>
                {registeringPush
                  ? 'Registering device...'
                  : browserStatus.permission === 'granted'
                    ? 'Refresh Browser / FCM Push Token'
                    : 'Enable Browser Push Notifications'}
              </span>
            </button>
            {!hasFcmVapidKey() && (
              <span className="text-muted text-sm">
                Add <code>VITE_FIREBASE_VAPID_KEY</code> in <code>client/.env</code> for background
                FCM push tokens.
              </span>
            )}
          </div>

          <AlertBanner type="info">
            <strong>Web Platform Notice:</strong> Browser notifications and sound alerts work
            reliably while your browser is open (including minimized tabs with FCM service worker
            push). Web browsers cannot guarantee native alarm wakeups if the browser process is
            completely closed or OS Do Not Disturb blocks web notifications.
          </AlertBanner>

          {tokens.length > 0 && (
            <div className="form-stack" style={{ gap: '0.4rem' }}>
              <div className="form-label">Registered Push Devices ({tokens.length})</div>
              {tokens.map((tok) => (
                <div key={tok.id} className="flex-between text-sm">
                  <span>
                    {tok.deviceLabel || 'Web Browser'} ·{' '}
                    <span className="text-muted">{tok.active ? 'Active' : 'Inactive'}</span>
                  </span>
                  <button
                    type="button"
                    className="btn btn-danger-outline btn-xs"
                    onClick={() => handleRemoveToken(tok.id)}
                  >
                    <Trash2 size={13} />
                    <span>Remove</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Sound Preferences */}
        <div className="form-grid-2">
          <div className="form-field">
            <label className="checkbox-label" style={{ marginBottom: '0.5rem' }}>
              <input
                type="checkbox"
                name="soundEnabled"
                checked={form.soundEnabled}
                onChange={handleChange}
              />
              <span>Play audible chime when reminders become due</span>
            </label>

            <label htmlFor="pref-soundTone" className="form-label">
              Alarm Sound Tone
            </label>
            <div className="flex-row">
              <select
                id="pref-soundTone"
                name="soundTone"
                className="select"
                style={{ flex: 1 }}
                value={form.soundTone}
                onChange={handleChange}
                disabled={!form.soundEnabled}
              >
                {SOUND_TONE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleTestSound}
                disabled={!form.soundEnabled || form.soundTone === 'silent'}
              >
                <Volume2 size={15} />
                <span>Test</span>
              </button>
            </div>
          </div>

          <div className="form-field">
            <label htmlFor="pref-timezone" className="form-label">
              Your Timezone
            </label>
            <div className="flex-row">
              <select
                id="pref-timezone"
                name="timezone"
                className="select"
                style={{ flex: 1 }}
                value={form.timezone}
                onChange={handleChange}
              >
                {timezones.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() =>
                  setForm((prev) => ({ ...prev, timezone: getBrowserTimezone() }))
                }
              >
                <Globe size={15} />
                <span>Detect</span>
              </button>
            </div>
          </div>
        </div>

        {/* Snooze & Missed Window */}
        <div className="form-grid-2">
          <div className="form-field">
            <label htmlFor="pref-snoozeDuration" className="form-label">
              Default Snooze Duration
            </label>
            <select
              id="pref-snoozeDuration"
              name="snoozeDurationMinutes"
              className="select"
              value={form.snoozeDurationMinutes}
              onChange={handleChange}
            >
              {SNOOZE_DURATION_OPTIONS.map((m) => (
                <option key={m} value={m}>
                  {m} minutes
                </option>
              ))}
            </select>
          </div>

          <div className="form-field">
            <label htmlFor="pref-maxSnooze" className="form-label">
              Maximum Snooze Attempts per Dose
            </label>
            <select
              id="pref-maxSnooze"
              name="maxSnoozeAttempts"
              className="select"
              value={form.maxSnoozeAttempts}
              onChange={handleChange}
            >
              {[0, 1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n === 0 ? 'Disabled (0 snoozes)' : `${n} snooze${n === 1 ? '' : 's'}`}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="form-field">
          <label htmlFor="pref-missedWindow" className="form-label">
            Mark Unconfirmed Dose as Missed After
          </label>
          <select
            id="pref-missedWindow"
            name="missedWindowMinutes"
            className="select"
            value={form.missedWindowMinutes}
            onChange={handleChange}
          >
            {MISSED_WINDOW_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {/* Notification Event Checkboxes */}
        <div className="section-subcard form-stack">
          <span className="form-label">Notify Me When</span>
          <label className="checkbox-label">
            <input
              type="checkbox"
              name="notifyOnDue"
              checked={form.notifyOnDue}
              onChange={handleChange}
            />
            <span>A scheduled medicine becomes due</span>
          </label>
          <label className="checkbox-label">
            <input
              type="checkbox"
              name="notifyOnSnoozeEnd"
              checked={form.notifyOnSnoozeEnd}
              onChange={handleChange}
            />
            <span>A snoozed reminder returns</span>
          </label>
          <label className="checkbox-label">
            <input
              type="checkbox"
              name="notifyOnMissed"
              checked={form.notifyOnMissed}
              onChange={handleChange}
            />
            <span>A reminder passes its confirmation window without action</span>
          </label>
        </div>

        <div className="form-actions">
          <button type="submit" className="btn btn-primary" disabled={saving}>
            <Save size={17} />
            <span>{saving ? 'Saving Preferences...' : 'Save Reminder Preferences'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
