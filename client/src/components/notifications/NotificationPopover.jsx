import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  CheckCheck,
  ExternalLink,
  Settings,
  X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { usePreferences } from '../../context/PreferencesContext';
import { useNotifications } from '../../hooks/useNotifications';
import { formatDateValue } from '../../utils/patientValidation';

const QUICK_PREF_TOGGLES = [
  { key: 'medicineReminders', label: 'Medicine Reminders' },
  { key: 'missedMedicineAlerts', label: 'Missed Medicine Alerts' },
  { key: 'refillAlerts', label: 'Medicine Refill Alerts' },
  { key: 'familyUpdates', label: 'Family Activity Updates' },
  { key: 'connectionRequests', label: 'Connection Requests' },
  { key: 'medicineScheduleUpdates', label: 'Schedule & Rx Updates' },
  { key: 'permissionChanges', label: 'Permission Changes' },
  { key: 'messageNotifications', label: 'Family Messages' },
  { key: 'hideSensitivePushPreviews', label: 'Hide Sensitive Push Previews' },
];

export function NotificationPopover() {
  const { t } = usePreferences();
  const {
    notifications,
    unreadCount,
    preferences,
    loading,
    markRead,
    markAllRead,
    dismiss,
    updatePreferences,
  } = useNotifications();

  const [open, setOpen] = useState(false);
  const [view, setView] = useState('list'); // 'list' | 'settings'
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [savingKey, setSavingKey] = useState('');
  const [saveHint, setSaveHint] = useState('');
  const wrapRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const handleOutside = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  const visibleItems = useMemo(() => {
    const list = onlyUnread ? notifications.filter((n) => !n.read) : notifications;
    return list.slice(0, 40);
  }, [notifications, onlyUnread]);

  const handleToggleOpen = () => {
    setOpen((prev) => {
      if (!prev) setView('list');
      return !prev;
    });
  };

  const handleTogglePref = async (key) => {
    setSavingKey(key);
    setSaveHint('');
    try {
      await updatePreferences({
        ...preferences,
        [key]: !preferences[key],
      });
      setSaveHint('Saved');
      setTimeout(() => setSaveHint(''), 1500);
    } catch {
      setSaveHint('Could not save');
    } finally {
      setSavingKey('');
    }
  };

  return (
    <div className="notif-popover-wrap" ref={wrapRef}>
      <button
        type="button"
        className={`notif-bell-icon-btn ${open ? 'open' : ''}`}
        onClick={handleToggleOpen}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
        title="Notifications"
      >
        <Bell size={19} />
        {unreadCount > 0 && (
          <span className="unread-badge-red">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          className="notif-popover-panel"
          role="dialog"
          aria-label={view === 'settings' ? 'Notification settings' : 'Notifications'}
        >
          {/* Header */}
          <div className="notif-popover-header">
            {view === 'settings' ? (
              <div className="flex-row" style={{ gap: '0.45rem' }}>
                <button
                  type="button"
                  className="notif-icon-action"
                  onClick={() => setView('list')}
                  aria-label="Back to notifications"
                >
                  <ArrowLeft size={16} />
                </button>
                <strong style={{ fontSize: '0.98rem' }}>{t('notifications.settings')}</strong>
                {saveHint && (
                  <span style={{ fontSize: '0.75rem', color: 'var(--success)', fontWeight: 700 }}>
                    {saveHint}
                  </span>
                )}
              </div>
            ) : (
              <div className="flex-row" style={{ gap: '0.45rem' }}>
                <strong style={{ fontSize: '0.98rem' }}>{t('notifications.title')}</strong>
                {unreadCount > 0 && (
                  <span className="badge badge-info" style={{ fontSize: '0.72rem' }}>
                    {unreadCount}
                  </span>
                )}
              </div>
            )}

            <div className="flex-row" style={{ gap: '0.25rem' }}>
              {view === 'list' && unreadCount > 0 && (
                <button
                  type="button"
                  className="notif-icon-action"
                  onClick={markAllRead}
                  title="Mark all as read"
                  aria-label="Mark all as read"
                >
                  <CheckCheck size={16} />
                </button>
              )}

              {view === 'list' && (
                <button
                  type="button"
                  className="notif-icon-action"
                  onClick={() => setView('settings')}
                  title="Notification settings"
                  aria-label="Notification settings"
                >
                  <Settings size={16} />
                </button>
              )}

              <button
                type="button"
                className="notif-icon-action"
                onClick={() => setOpen(false)}
                aria-label="Close notifications"
              >
                <X size={16} />
              </button>
            </div>
          </div>

          {/* VIEW 1: NOTIFICATION LIST */}
          {view === 'list' ? (
            <>
              <div className="notif-popover-subbar">
                <button
                  type="button"
                  className={`notif-filter-pill ${!onlyUnread ? 'active' : ''}`}
                  onClick={() => setOnlyUnread(false)}
                >
                  All
                </button>
                <button
                  type="button"
                  className={`notif-filter-pill ${onlyUnread ? 'active' : ''}`}
                  onClick={() => setOnlyUnread(true)}
                >
                  Unread ({unreadCount})
                </button>
              </div>

              <div className="notif-popover-body">
                {loading ? (
                  <div className="notif-popover-empty">Loading notifications...</div>
                ) : visibleItems.length === 0 ? (
                  <div className="notif-popover-empty">
                    <Bell size={24} color="#94a3b8" style={{ marginBottom: '0.4rem' }} />
                    <div style={{ fontWeight: 700, color: 'var(--text)' }}>
                      {onlyUnread ? 'No unread notifications' : "You're all caught up"}
                    </div>
                    <div className="text-muted text-sm">
                      New medicine, refill, family, and message alerts will appear here.
                    </div>
                  </div>
                ) : (
                  visibleItems.map((item) => {
                    const id = item.id || item.notificationId;
                    return (
                      <div
                        key={id}
                        className={`notif-pop-row ${!item.read ? 'unread' : ''}`}
                        onClick={() => {
                          if (!item.read) markRead(id);
                        }}
                      >
                        <div className="notif-pop-dot-col">
                          <span className={`notif-pop-dot ${!item.read ? 'active' : ''}`} />
                        </div>

                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div className="notif-pop-title">{item.title}</div>
                          <div className="notif-pop-msg">{item.message}</div>
                          <div className="flex-between mt-1" style={{ gap: '0.5rem' }}>
                            <span className="notif-pop-time">
                              {formatDateValue(item.createdAt, true)}
                            </span>
                            {item.actionUrl && item.actionUrl !== '/notifications' && (
                              <Link
                                to={item.actionUrl}
                                className="notif-pop-open"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (!item.read) markRead(id);
                                  setOpen(false);
                                }}
                              >
                                <span>View</span>
                                <ExternalLink size={11} />
                              </Link>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          className="notif-icon-action"
                          onClick={(e) => {
                            e.stopPropagation();
                            dismiss(id);
                          }}
                          title="Dismiss"
                          aria-label="Dismiss notification"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </>
          ) : (
            /* VIEW 2: INLINE NOTIFICATION SETTINGS */
            <div className="notif-popover-body" style={{ padding: '0.75rem 1rem' }}>
              <div className="form-stack" style={{ gap: '0.55rem' }}>
                {QUICK_PREF_TOGGLES.map((item) => {
                  const checked = Boolean(preferences[item.key]);
                  return (
                    <div key={item.key} className="perm-switch-row" style={{ padding: '0.2rem 0' }}>
                      <span style={{ fontSize: '0.88rem', fontWeight: 500 }}>{item.label}</span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={checked}
                        aria-label={item.label}
                        className={`toggle-switch ${checked ? 'on' : ''}`}
                        disabled={savingKey === item.key}
                        onClick={() => handleTogglePref(item.key)}
                      >
                        <span className="toggle-thumb" />
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="notif-popover-footer">
                <Link
                  to="/notifications?tab=preferences"
                  onClick={() => setOpen(false)}
                  style={{ fontSize: '0.82rem', fontWeight: 700 }}
                >
                  Push devices &amp; advanced settings ›
                </Link>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
