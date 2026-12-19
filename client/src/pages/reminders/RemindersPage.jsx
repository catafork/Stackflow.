import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  History,
  Lock,
  Pill,
  RefreshCw,
  Settings,
  SkipForward,
  User,
  Users,
  WifiOff,
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertBanner } from '../../components/common/AlertBanner';
import { StatusBadge } from '../../components/common/StatusBadge';
import { ReminderCard } from '../../components/reminders/ReminderCard';
import { ReminderPreferencesForm } from '../../components/reminders/ReminderPreferencesForm';
import { useAuth } from '../../hooks/useAuth';
import { useConnections } from '../../hooks/useConnections';
import { useReminders } from '../../hooks/useReminders';
import { subscribeToReminderEvents } from '../../services/reminderService';
import { formatTime12Hour } from '../../utils/medicineValidation';
import { formatDateValue } from '../../utils/patientValidation';
import {
  addDaysToIsoDate,
  formatCountdownLabel,
  formatReminderClockTime,
  toMillisSafe,
} from '../../utils/reminderEngine';
import { sanitizePermissions } from '../../utils/validation';

const EVENT_LABELS = {
  generated: 'Reminder Generated',
  due: 'Reminder Became Due',
  taken: 'Confirmed Taken',
  skipped: 'Marked Skipped',
  snoozed: 'Snoozed',
  missed: 'Marked Missed',
  cancelled: 'Schedule Changed',
  notification_sent: 'Push Notification Delivered',
  notification_failed: 'Push Notification Failed',
};

export function RemindersPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { firebaseUser, userProfile } = useAuth();
  const { activeOutgoing } = useConnections();

  const initialTab = searchParams.get('tab') || 'dashboard';
  const [activeTab, setActiveTab] = useState(initialTab);
  const [selectedOwnerId, setSelectedOwnerId] = useState('self');
  const [selectedDate, setSelectedDate] = useState('');
  const [events, setEvents] = useState([]);
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');

  useEffect(() => {
    const paramTab = searchParams.get('tab');
    if (paramTab && ['dashboard', 'history', 'preferences'].includes(paramTab)) {
      setActiveTab(paramTab);
    }
  }, [searchParams]);

  // Connected users who granted permission to view or record reminders
  const accessibleConnections = useMemo(
    () =>
      activeOutgoing.filter((c) => {
        const p = sanitizePermissions(c.permissions);
        return p.viewMedicines || p.viewReminderHistory || p.recordReminders;
      }),
    [activeOutgoing]
  );

  const isOwnWorkspace = selectedOwnerId === 'self';
  const currentConnection = useMemo(
    () =>
      isOwnWorkspace
        ? null
        : accessibleConnections.find((c) => (c.ownerId || c.patientId) === selectedOwnerId) ||
          null,
    [isOwnWorkspace, accessibleConnections, selectedOwnerId]
  );

  const activePerms = sanitizePermissions(currentConnection?.permissions);
  const targetUserId = isOwnWorkspace ? firebaseUser?.uid : selectedOwnerId;
  const canRecord = isOwnWorkspace || activePerms.recordReminders;
  const canSync = isOwnWorkspace || activePerms.editMedicines;
  const canViewHistory = isOwnWorkspace || activePerms.viewReminderHistory;

  const {
    medicineMap,
    scheduleMap,
    preferences,
    todayLocalDate,
    activeDate,
    nowMs,
    isOffline,
    loading,
    syncing,
    error,
    categorized,
    busyReminderIds,
    syncNow,
    handleTaken,
    handleSkipped,
    handleSnooze,
    updatePreferences,
  } = useReminders({
    targetUserId,
    canView: Boolean(targetUserId),
    canSync,
    canRecord,
    selectedLocalDate: selectedDate || null,
  });

  // Live reminder event history when viewing own workspace or granted viewReminderHistory
  useEffect(() => {
    if (!targetUserId || !canViewHistory) {
      setEvents([]);
      return undefined;
    }
    return subscribeToReminderEvents(targetUserId, setEvents, () => {});
  }, [targetUserId, canViewHistory]);

  const ownerLabel = isOwnWorkspace
    ? userProfile?.fullName || 'My Reminders'
    : currentConnection?.ownerName || 'Connected User';

  const onTaken = async (rem) => {
    setActionError('');
    setNotice('');
    try {
      await handleTaken(rem);
      const med = medicineMap[rem.medicineId];
      setNotice(`Confirmed ${med?.medicineName || 'medicine'} as Taken.`);
    } catch (err) {
      setActionError(err.message || 'Could not confirm medicine as Taken.');
    }
  };

  const onSkipped = async (rem, reason) => {
    setActionError('');
    setNotice('');
    try {
      await handleSkipped(rem, reason);
      const med = medicineMap[rem.medicineId];
      setNotice(`Recorded ${med?.medicineName || 'medicine'} as Skipped.`);
    } catch (err) {
      setActionError(err.message || 'Could not mark medicine as Skipped.');
    }
  };

  const onSnooze = async (rem, minutes) => {
    setActionError('');
    setNotice('');
    try {
      const updated = await handleSnooze(rem, minutes);
      if (updated) {
        const med = medicineMap[rem.medicineId];
        const nextClock = formatReminderClockTime(
          toMillisSafe(updated.snoozedUntil),
          rem.timezone || preferences.timezone
        );
        setNotice(
          `Snoozed ${med?.medicineName || 'medicine'} for ${minutes} min — next reminder at ${nextClock}.`
        );
      }
    } catch (err) {
      setActionError(err.message || 'Could not snooze reminder.');
    }
  };

  const handleTabChange = (nextTab) => {
    setActiveTab(nextTab);
    setSearchParams(nextTab === 'dashboard' ? {} : { tab: nextTab });
  };

  const nextMed = categorized.nextUpcoming ? medicineMap[categorized.nextUpcoming.medicineId] : null;

  return (
    <div className="container">
      <div className="page-header">
        <div>
          <h1 className="page-title">Medicine Reminders &amp; Alarms</h1>
          <p className="page-subtitle">
            Automatic reminders generated from your active medicine schedules — confirm Taken,
            Skipped, or Snooze in real time.
          </p>
        </div>

        <div className="flex-row">
          {canSync && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={syncNow}
              disabled={syncing || isOffline}
            >
              <RefreshCw size={16} />
              <span>{syncing ? 'Syncing...' : 'Sync Schedules'}</span>
            </button>
          )}
          <Link to="/medicines" className="btn btn-primary">
            <Pill size={16} />
            <span>Manage Schedules</span>
          </Link>
        </div>
      </div>

      {/* Workspace Switcher */}
      <div className="workspace-switcher" role="group" aria-label="Choose reminder profile">
        <span className="text-sm text-muted" style={{ fontWeight: 600 }}>
          Viewing:
        </span>
        <button
          type="button"
          className={`tag-pill-btn ${isOwnWorkspace ? 'active' : ''}`}
          onClick={() => {
            setSelectedOwnerId('self');
            setNotice('');
            setActionError('');
          }}
        >
          <User size={15} />
          <span>My Reminders</span>
        </button>

        {accessibleConnections.map((conn) => {
          const ownerId = conn.ownerId || conn.patientId;
          const p = sanitizePermissions(conn.permissions);
          const active = selectedOwnerId === ownerId;
          return (
            <button
              key={ownerId}
              type="button"
              className={`tag-pill-btn ${active ? 'active' : ''}`}
              onClick={() => {
                setSelectedOwnerId(ownerId);
                if (activeTab === 'preferences') handleTabChange('dashboard');
                setNotice('');
                setActionError('');
              }}
            >
              <Users size={15} />
              <span>{conn.ownerName || 'Connected User'}</span>
              <span
                className="badge badge-neutral"
                style={{
                  background: active ? 'rgba(255,255,255,0.2)' : undefined,
                  color: active ? '#fff' : undefined,
                  border: 'none',
                  fontSize: '0.7rem',
                }}
              >
                {p.recordReminders ? 'Can Record' : 'View Only'}
              </span>
            </button>
          );
        })}
      </div>

      {isOffline && (
        <div className="mb-2">
          <AlertBanner type="warning">
            <div className="flex-row">
              <WifiOff size={16} />
              <span>
                You are currently offline. Live countdowns remain active and changes will
                synchronize automatically once your connection returns.
              </span>
            </div>
          </AlertBanner>
        </div>
      )}

      {!isOwnWorkspace && !canRecord && (
        <div className="mb-2">
          <AlertBanner type="info">
            <div className="flex-row">
              <Lock size={16} />
              <span>
                Read-only monitoring for <strong>{ownerLabel}</strong>. Marking Taken, Skipped, or
                Snooze on their behalf requires explicit <strong>Record Taken / Skipped / Snooze</strong>{' '}
                permission.
              </span>
            </div>
          </AlertBanner>
        </div>
      )}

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

      {/* Navigation Tabs */}
      <div className="flex-between mb-2">
        <div className="reminder-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'dashboard'}
            className={`reminder-tab-btn ${activeTab === 'dashboard' ? 'active' : ''}`}
            onClick={() => handleTabChange('dashboard')}
          >
            <Bell size={16} />
            <span>Daily Reminders</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'history'}
            className={`reminder-tab-btn ${activeTab === 'history' ? 'active' : ''}`}
            onClick={() => handleTabChange('history')}
          >
            <History size={16} />
            <span>Reminder History</span>
          </button>

          {isOwnWorkspace && (
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'preferences'}
              className={`reminder-tab-btn ${activeTab === 'preferences' ? 'active' : ''}`}
              onClick={() => handleTabChange('preferences')}
            >
              <Settings size={16} />
              <span>Preferences &amp; Sound</span>
            </button>
          )}
        </div>

        {activeTab === 'dashboard' && (
          <div className="flex-row" style={{ gap: '0.4rem' }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              aria-label="Previous day"
              onClick={() => setSelectedDate(addDaysToIsoDate(activeDate, -1))}
            >
              <ChevronLeft size={16} />
            </button>
            <input
              type="date"
              aria-label="Select reminder date"
              className="input"
              style={{ width: 'auto', minHeight: '36px', padding: '0.3rem 0.65rem' }}
              value={activeDate}
              onChange={(e) => setSelectedDate(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              aria-label="Next day"
              onClick={() => setSelectedDate(addDaysToIsoDate(activeDate, 1))}
            >
              <ChevronRight size={16} />
            </button>
            {activeDate !== todayLocalDate && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setSelectedDate('')}
              >
                Today
              </button>
            )}
          </div>
        )}
      </div>

      {/* TAB 1: DAILY REMINDERS DASHBOARD */}
      {activeTab === 'dashboard' && (
        <>
          {/* 5 Summary KPI Cards */}
          <div className="stats-grid-5">
            <div className="stat-card">
              <div>
                <div className="stat-label">Scheduled ({activeDate === todayLocalDate ? 'Today' : activeDate})</div>
                <div className="stat-value">{categorized.stats.total}</div>
              </div>
              <Calendar size={22} color="var(--primary)" />
            </div>

            <div className="stat-card">
              <div>
                <div className="stat-label">Taken</div>
                <div className="stat-value">{categorized.stats.taken}</div>
              </div>
              <CheckCircle2 size={22} color="#15803d" />
            </div>

            <div className="stat-card">
              <div>
                <div className="stat-label">Remaining</div>
                <div className="stat-value">{categorized.stats.remaining}</div>
              </div>
              <Clock size={22} color="#0369a1" />
            </div>

            <div className="stat-card">
              <div>
                <div className="stat-label">Skipped</div>
                <div className="stat-value">{categorized.stats.skipped}</div>
              </div>
              <SkipForward size={22} color="#64748b" />
            </div>

            <div className="stat-card">
              <div>
                <div className="stat-label">Missed</div>
                <div className="stat-value">{categorized.stats.missed}</div>
              </div>
              <AlertTriangle size={22} color="#b91c1c" />
            </div>
          </div>

          {/* Next Upcoming Medicine Highlight */}
          {categorized.nextUpcoming && (
            <div className="hero-banner mb-2">
              <div>
                <div className="flex-row mb-1">
                  <span className="badge badge-info">Next Upcoming Medicine</span>
                  <StatusBadge status={categorized.nextUpcoming.effectiveStatus} />
                </div>
                <h2 style={{ margin: 0, fontSize: '1.25rem' }}>
                  {nextMed?.medicineName || 'Scheduled Medicine'}
                  {nextMed?.strength ? ` (${nextMed.strength})` : ''} ·{' '}
                  {formatTime12Hour(categorized.nextUpcoming.scheduledTime)}
                </h2>
                <p className="text-muted text-sm" style={{ margin: '0.2rem 0 0' }}>
                  {nextMed?.dosageInstructions || 'Take as prescribed'} ·{' '}
                  {formatCountdownLabel(categorized.nextUpcoming.effectiveTriggerMs, nowMs)}
                </p>
              </div>
              {canRecord && (
                <div className="flex-row">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={busyReminderIds.has(
                      categorized.nextUpcoming.docId || categorized.nextUpcoming.reminderId
                    )}
                    onClick={() => onTaken(categorized.nextUpcoming)}
                  >
                    <CheckCircle2 size={16} />
                    <span>Mark Taken</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {loading ? (
            <div className="card flex-row">
              <span className="spinner" />
              <span className="text-muted">Loading medicine reminders...</span>
            </div>
          ) : categorized.stats.total === 0 ? (
            <div className="card empty-state">
              <h3 style={{ margin: '0 0 0.4rem' }}>No reminders scheduled for {activeDate}</h3>
              <p className="text-muted text-sm" style={{ margin: '0 0 1rem' }}>
                Reminders are generated automatically from active medicine schedules. Add a
                medicine with daily reminder times to begin receiving alarms.
              </p>
              <Link to="/medicines/new" className="btn btn-primary btn-sm">
                <Pill size={15} />
                <span>Add Medicine &amp; Schedule</span>
              </Link>
            </div>
          ) : (
            <div className="form-stack" style={{ gap: '1.35rem' }}>
              {/* Overdue */}
              {categorized.overdue.length > 0 && (
                <section>
                  <div className="reminder-section-header">
                    <h2 style={{ margin: 0, fontSize: '1.12rem', color: 'var(--danger)' }}>
                      Overdue ({categorized.overdue.length})
                    </h2>
                    <span className="badge badge-danger">Needs Attention</span>
                  </div>
                  <div className="form-stack">
                    {categorized.overdue.map((rem) => (
                      <ReminderCard
                        key={rem.docId || rem.reminderId}
                        reminder={rem}
                        medicine={medicineMap[rem.medicineId]}
                        schedule={scheduleMap[rem.scheduleId]}
                        preferences={preferences}
                        nowMs={nowMs}
                        canRecord={canRecord}
                        busy={busyReminderIds.has(rem.docId || rem.reminderId)}
                        onTaken={onTaken}
                        onSkipped={onSkipped}
                        onSnooze={onSnooze}
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* Due Now */}
              {categorized.dueNow.length > 0 && (
                <section>
                  <div className="reminder-section-header">
                    <h2 style={{ margin: 0, fontSize: '1.12rem', color: '#b45309' }}>
                      Due Now ({categorized.dueNow.length})
                    </h2>
                    <span className="badge badge-warning">Action Due</span>
                  </div>
                  <div className="form-stack">
                    {categorized.dueNow.map((rem) => (
                      <ReminderCard
                        key={rem.docId || rem.reminderId}
                        reminder={rem}
                        medicine={medicineMap[rem.medicineId]}
                        schedule={scheduleMap[rem.scheduleId]}
                        preferences={preferences}
                        nowMs={nowMs}
                        canRecord={canRecord}
                        busy={busyReminderIds.has(rem.docId || rem.reminderId)}
                        onTaken={onTaken}
                        onSkipped={onSkipped}
                        onSnooze={onSnooze}
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* Upcoming */}
              <section>
                <div className="reminder-section-header">
                  <h2 style={{ margin: 0, fontSize: '1.12rem' }}>
                    Upcoming ({categorized.upcoming.length})
                  </h2>
                  <span className="badge badge-info">Scheduled</span>
                </div>
                {categorized.upcoming.length === 0 ? (
                  <div className="section-subcard text-muted text-sm">
                    No remaining upcoming reminders for {activeDate}.
                  </div>
                ) : (
                  <div className="form-stack">
                    {categorized.upcoming.map((rem) => (
                      <ReminderCard
                        key={rem.docId || rem.reminderId}
                        reminder={rem}
                        medicine={medicineMap[rem.medicineId]}
                        schedule={scheduleMap[rem.scheduleId]}
                        preferences={preferences}
                        nowMs={nowMs}
                        canRecord={canRecord}
                        busy={busyReminderIds.has(rem.docId || rem.reminderId)}
                        onTaken={onTaken}
                        onSkipped={onSkipped}
                        onSnooze={onSnooze}
                      />
                    ))}
                  </div>
                )}
              </section>

              {/* Completed (Taken & Skipped) */}
              <section>
                <div className="reminder-section-header">
                  <h2 style={{ margin: 0, fontSize: '1.12rem' }}>
                    Completed ({categorized.completed.length})
                  </h2>
                  <span className="badge badge-success">Recorded</span>
                </div>
                {categorized.completed.length === 0 ? (
                  <div className="section-subcard text-muted text-sm">
                    No medicines confirmed Taken or Skipped yet for {activeDate}.
                  </div>
                ) : (
                  <div className="form-stack">
                    {categorized.completed.map((rem) => (
                      <ReminderCard
                        key={rem.docId || rem.reminderId}
                        reminder={rem}
                        medicine={medicineMap[rem.medicineId]}
                        schedule={scheduleMap[rem.scheduleId]}
                        preferences={preferences}
                        nowMs={nowMs}
                        canRecord={false}
                      />
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}
        </>
      )}

      {/* TAB 2: REMINDER HISTORY */}
      {activeTab === 'history' && (
        <div className="card form-stack">
          <div className="card-top">
            <div>
              <h2 className="card-title">Reminder Event History</h2>
              <p className="card-subtitle">
                Immutable log of Taken, Skipped, Snoozed, Missed, and Notification events.
              </p>
            </div>
            <History size={22} color="var(--primary)" />
          </div>

          {!canViewHistory ? (
            <div className="section-subcard text-muted text-sm flex-row">
              <Lock size={16} />
              <span>
                Reminder history is denied by <strong>{ownerLabel}</strong>. Ask them to enable{' '}
                <strong>View reminder history</strong> in Connections.
              </span>
            </div>
          ) : events.length === 0 ? (
            <div className="section-subcard text-muted text-sm">
              No reminder events recorded yet. Events appear automatically as doses are taken,
              skipped, snoozed, or missed.
            </div>
          ) : (
            <div className="form-stack">
              {events.map((ev) => {
                const med = medicineMap[ev.medicineId];
                return (
                  <div key={ev.id || ev.eventId} className="section-subcard flex-between">
                    <div>
                      <div className="flex-row">
                        <strong>{EVENT_LABELS[ev.eventType] || ev.eventType}</strong>
                        <StatusBadge status={ev.newStatus || ev.eventType} />
                      </div>
                      <div className="text-muted text-sm mt-1">
                        {med?.medicineName || ev.medicineId}
                        {ev.metadata?.snoozeMinutes
                          ? ` · Snoozed ${ev.metadata.snoozeMinutes} min`
                          : ''}
                        {ev.metadata?.skipReason ? ` · Reason: ${ev.metadata.skipReason}` : ''}
                      </div>
                    </div>
                    <span className="text-muted text-sm">{formatDateValue(ev.timestamp, true)}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: REMINDER PREFERENCES (Owner only) */}
      {activeTab === 'preferences' && isOwnWorkspace && (
        <ReminderPreferencesForm
          userId={firebaseUser?.uid}
          preferences={preferences}
          onSave={updatePreferences}
        />
      )}
    </div>
  );
}
