import { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  CheckCheck,
  CheckCircle2,
  ExternalLink,
  Save,
  Settings,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AlertBanner } from '../../components/common/AlertBanner';
import { useAuth } from '../../hooks/useAuth';
import { useNotifications } from '../../hooks/useNotifications';
import {
  getBrowserNotificationStatus,
  hasFcmVapidKey,
  listUserNotificationTokens,
  registerFcmDeviceToken,
  removeNotificationToken,
} from '../../services/notificationService';
import {
  groupNotificationsByDate,
  NOTIFICATION_CATEGORIES,
} from '../../utils/notificationTypes';
import { formatDateValue } from '../../utils/patientValidation';

const CATEGORY_BADGE_MAP = {
  medicine: { label: 'Medicine', cls: 'badge-warning' },
  refill: { label: 'Refill Alert', cls: 'badge-danger' },
  family: { label: 'Family Update', cls: 'badge-info' },
  medicine_update: { label: 'Medicine & Rx', cls: 'badge-info' },
  connection: { label: 'Connection', cls: 'badge-success' },
  message: { label: 'Message', cls: 'badge-neutral' },
};

const PREFERENCE_FIELDS = [
  {
    key: 'medicineReminders',
    label: 'Medicine Reminder Notifications',
    description: 'Upcoming, due now, and snoozed medicine alerts.',
  },
  {
    key: 'missedMedicineAlerts',
    label: 'Missed Medicine Alerts',
    description: 'Alerts when a scheduled reminder passes its confirmation window.',
  },
  {
    key: 'refillAlerts',
    label: 'Medicine Refill Alerts',
    description: 'Alerts when tracked medicine inventory runs low, hits refill threshold, or runs out.',
  },
  {
    key: 'familyUpdates',
    label: 'Family Updates',
    description: 'Authorized alerts when connected users mark medicines Taken, Skipped, or Missed.',
  },
  {
    key: 'connectionRequests',
    label: 'Connection Requests & Status',
    description: 'New invitations, accepted/rejected requests, and removed connections.',
  },
  {
    key: 'medicineScheduleUpdates',
    label: 'Medicine Schedule Updates',
    description: 'Schedule creations, time edits, completions, and discontinuations.',
  },
  {
    key: 'prescriptionUpdates',
    label: 'Prescription Updates',
    description: 'Uploaded or updated prescription references (Category 10 ready).',
  },
  {
    key: 'permissionChanges',
    label: 'Permission Changes',
    description: 'Alerts when a connected user grants or revokes permission scopes.',
  },
  {
    key: 'messageNotifications',
    label: 'Message Notifications',
    description: 'Alerts for incoming private care messages from connected users.',
  },
];

export function NotificationsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { firebaseUser } = useAuth();
  const {
    notifications,
    unreadCount,
    preferences,
    loading,
    error,
    markRead,
    markAllRead,
    dismiss,
    updatePreferences,
  } = useNotifications();

  const [activeTab, setActiveTab] = useState(
    searchParams.get('tab') === 'preferences' ? 'preferences' : 'center'
  );
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [unreadOnly, setUnreadOnly] = useState(false);

  const [prefForm, setPrefForm] = useState(preferences);
  const [tokens, setTokens] = useState([]);
  const [browserStatus, setBrowserStatus] = useState(() => getBrowserNotificationStatus());
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [registeringPush, setRegisteringPush] = useState(false);
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');

  useEffect(() => {
    setPrefForm(preferences);
  }, [preferences]);

  useEffect(() => {
    if (!firebaseUser?.uid) return;
    listUserNotificationTokens(firebaseUser.uid)
      .then(setTokens)
      .catch(() => {});
  }, [firebaseUser?.uid]);

  const filteredNotifications = useMemo(
    () =>
      notifications.filter((n) => {
        if (categoryFilter !== 'all' && n.category !== categoryFilter) return false;
        if (unreadOnly && n.read) return false;
        return true;
      }),
    [notifications, categoryFilter, unreadOnly]
  );

  const grouped = useMemo(
    () => groupNotificationsByDate(filteredNotifications),
    [filteredNotifications]
  );

  const handleOpenNotification = async (notif) => {
    const id = notif.id || notif.notificationId;
    if (!notif.read) {
      markRead(id).catch(() => {});
    }
    if (notif.actionUrl) {
      navigate(notif.actionUrl);
    }
  };

  const handleMarkAllRead = async () => {
    setActionError('');
    try {
      await markAllRead();
      setNotice('All notifications marked as read.');
    } catch (err) {
      setActionError(err.message || 'Could not mark notifications as read.');
    }
  };

  const handleSavePreferences = async (e) => {
    e.preventDefault();
    setActionError('');
    setNotice('');
    setSavingPrefs(true);
    try {
      await updatePreferences(prefForm);
      setNotice('Notification preferences saved and synchronized across your devices.');
    } catch (err) {
      setActionError(err.message || 'Unable to save notification preferences.');
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleRegisterPush = async () => {
    setActionError('');
    setNotice('');
    setRegisteringPush(true);
    try {
      const res = await registerFcmDeviceToken(firebaseUser.uid);
      setBrowserStatus(getBrowserNotificationStatus());
      if (res.tokenId) {
        setTokens(await listUserNotificationTokens(firebaseUser.uid));
      }
      setNotice(res.message);
    } catch (err) {
      setBrowserStatus(getBrowserNotificationStatus());
      setActionError(err.message || 'Could not enable browser push notifications.');
    } finally {
      setRegisteringPush(false);
    }
  };

  const handleRemoveToken = async (tokenId) => {
    setActionError('');
    try {
      await removeNotificationToken(tokenId);
      setTokens((prev) => prev.filter((t) => t.id !== tokenId));
      setNotice('Removed registered notification device.');
    } catch (err) {
      setActionError(err.message || 'Could not remove device token.');
    }
  };

  return (
    <div className="container">
      <div className="page-header">
        <div>
          <div className="flex-row" style={{ gap: '0.5rem' }}>
            <Bell size={24} color="var(--primary)" />
            <h1 className="page-title">Notification Center</h1>
            {unreadCount > 0 && <span className="badge badge-warning">{unreadCount} Unread</span>}
          </div>
          <p className="page-subtitle">
            Real-time alerts for medicine reminders, authorized family updates, schedules,
            connections, and permissions.
          </p>
        </div>

        {activeTab === 'center' && unreadCount > 0 && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleMarkAllRead}>
            <CheckCheck size={16} />
            <span>Mark All Read</span>
          </button>
        )}
      </div>

      {(error || actionError) && (
        <div className="mb-2">
          <AlertBanner type="danger">{error || actionError}</AlertBanner>
        </div>
      )}
      {notice && (
        <div className="mb-2">
          <AlertBanner type="success">{notice}</AlertBanner>
        </div>
      )}

      {/* Tabs */}
      <div className="mb-2">
        <div className="reminder-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'center'}
            className={`reminder-tab-btn ${activeTab === 'center' ? 'active' : ''}`}
            onClick={() => {
              setActiveTab('center');
              setSearchParams({});
            }}
          >
            <Bell size={16} />
            <span>All Notifications ({notifications.length})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'preferences'}
            className={`reminder-tab-btn ${activeTab === 'preferences' ? 'active' : ''}`}
            onClick={() => {
              setActiveTab('preferences');
              setSearchParams({ tab: 'preferences' });
            }}
          >
            <Settings size={16} />
            <span>Notification Settings</span>
          </button>
        </div>
      </div>

      {/* TAB 1: NOTIFICATION CENTER */}
      {activeTab === 'center' && (
        <div className="form-stack">
          <div className="card form-stack">
            <div className="flex-between">
              <div className="tag-pill-group" role="group" aria-label="Filter notifications">
                {NOTIFICATION_CATEGORIES.map((cat) => (
                  <button
                    key={cat.value}
                    type="button"
                    className={`tag-pill-btn ${categoryFilter === cat.value ? 'active' : ''}`}
                    onClick={() => setCategoryFilter(cat.value)}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              <label className="checkbox-label text-sm">
                <input
                  type="checkbox"
                  checked={unreadOnly}
                  onChange={(e) => setUnreadOnly(e.target.checked)}
                />
                <span>Unread only</span>
              </label>
            </div>

            {loading ? (
              <div className="text-muted text-sm">Loading notifications...</div>
            ) : grouped.length === 0 ? (
              <div className="empty-state">
                <h3 style={{ margin: '0 0 0.35rem' }}>You&apos;re all caught up</h3>
                <p className="text-muted text-sm" style={{ margin: 0 }}>
                  {unreadOnly || categoryFilter !== 'all'
                    ? 'No notifications match your current filter.'
                    : 'Real-time notifications for reminders, connections, and authorized family activity will appear here automatically.'}
                </p>
              </div>
            ) : (
              <div className="form-stack" style={{ gap: '1.1rem' }}>
                {grouped.map((group) => (
                  <section key={group.label} className="form-stack" style={{ gap: '0.55rem' }}>
                    <div className="form-label" style={{ color: 'var(--text-muted)' }}>
                      {group.label}
                    </div>
                    {group.items.map((notif) => {
                      const id = notif.id || notif.notificationId;
                      const badge = CATEGORY_BADGE_MAP[notif.category] || {
                        label: notif.category || 'Update',
                        cls: 'badge-neutral',
                      };
                      return (
                        <article
                          key={id}
                          className={`notif-item ${notif.read ? '' : 'unread'}`}
                        >
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div className="flex-row" style={{ gap: '0.45rem' }}>
                              <strong>{notif.title}</strong>
                              <span className={`badge ${badge.cls}`}>{badge.label}</span>
                              {!notif.read && <span className="badge badge-warning">New</span>}
                            </div>
                            <p className="text-sm" style={{ margin: '0.3rem 0 0.35rem' }}>
                              {notif.message}
                            </p>
                            <div className="text-muted text-sm">
                              {formatDateValue(notif.createdAt, true)}
                            </div>
                          </div>

                          <div className="flex-row" style={{ gap: '0.35rem', flexShrink: 0 }}>
                            {notif.actionUrl && (
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => handleOpenNotification(notif)}
                              >
                                <ExternalLink size={14} />
                                <span>Open</span>
                              </button>
                            )}
                            {!notif.read && (
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => markRead(id)}
                                title="Mark as read"
                              >
                                <CheckCircle2 size={15} />
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-danger-outline btn-sm"
                              onClick={() => dismiss(id)}
                              title="Delete notification"
                              aria-label={`Delete notification ${notif.title}`}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </section>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: NOTIFICATION PREFERENCES */}
      {activeTab === 'preferences' && (
        <form className="card form-stack" onSubmit={handleSavePreferences}>
          <div className="card-top">
            <div>
              <h2 className="card-title">Personal Notification Settings</h2>
              <p className="card-subtitle">
                Only you can view or edit your notification preferences. Connected users cannot
                change these settings.
              </p>
            </div>
            <ShieldCheck size={22} color="var(--primary)" />
          </div>

          <div className="perm-list">
            {PREFERENCE_FIELDS.map((field) => (
              <label
                key={field.key}
                className={`perm-toggle-row ${prefForm[field.key] ? 'allowed' : ''}`}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.65rem' }}>
                  <input
                    type="checkbox"
                    checked={Boolean(prefForm[field.key])}
                    onChange={(e) =>
                      setPrefForm((prev) => ({ ...prev, [field.key]: e.target.checked }))
                    }
                    aria-label={field.label}
                  />
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>{field.label}</div>
                    <div className="text-muted text-sm">{field.description}</div>
                  </div>
                </div>
                <span className={`badge ${prefForm[field.key] ? 'badge-success' : 'badge-neutral'}`}>
                  {prefForm[field.key] ? 'On' : 'Off'}
                </span>
              </label>
            ))}
          </div>

          {/* Privacy-Safe Lock Screen Previews */}
          <div className="section-subcard form-stack">
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={Boolean(prefForm.hideSensitivePushPreviews)}
                onChange={(e) =>
                  setPrefForm((prev) => ({
                    ...prev,
                    hideSensitivePushPreviews: e.target.checked,
                  }))
                }
              />
              <span>
                <strong>Hide sensitive medicine &amp; prescription details in push previews</strong>{' '}
                (Recommended for lock-screen privacy)
              </span>
            </label>
          </div>

          {/* Push Device Management */}
          <div className="section-subcard form-stack">
            <div className="flex-between">
              <div>
                <strong>Web Push Devices (FCM)</strong>
                <div className="text-muted text-sm">
                  Browser permission: <strong>{browserStatus.permission}</strong>
                  {!hasFcmVapidKey() && ' · Add VITE_FIREBASE_VAPID_KEY for background FCM push'}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleRegisterPush}
                disabled={registeringPush || !browserStatus.supported}
              >
                <Bell size={15} />
                <span>{registeringPush ? 'Registering...' : 'Enable Push on This Device'}</span>
              </button>
            </div>

            {tokens.length > 0 && (
              <div className="form-stack" style={{ gap: '0.35rem' }}>
                {tokens.map((t) => (
                  <div key={t.id} className="flex-between text-sm">
                    <span>{t.deviceLabel || 'Web Browser'}</span>
                    <button
                      type="button"
                      className="btn btn-danger-outline btn-xs"
                      onClick={() => handleRemoveToken(t.id)}
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="form-actions">
            <button type="submit" className="btn btn-primary" disabled={savingPrefs}>
              <Save size={17} />
              <span>{savingPrefs ? 'Saving...' : 'Save Notification Settings'}</span>
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
