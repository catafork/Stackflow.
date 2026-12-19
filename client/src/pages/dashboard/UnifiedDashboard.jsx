import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BarChart3,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Cloud,
  Package,
  PlusCircle,
} from 'lucide-react';
import { AlertBanner } from '../../components/common/AlertBanner';
import { useAuth } from '../../hooks/useAuth';
import { useConnections } from '../../hooks/useConnections';
import { useReminders } from '../../hooks/useReminders';
import { formatTime12Hour } from '../../utils/medicineValidation';
import { sanitizePermissions } from '../../utils/validation';

function split12HourTime(hhmm = '08:00') {
  const formatted = formatTime12Hour(hhmm);
  const parts = formatted.split(' ');
  return {
    time: parts[0] || formatted,
    period: parts[1] || '',
  };
}

function getInitials(name = 'U') {
  return String(name)
    .split(' ')
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

export function UnifiedDashboard() {
  const { firebaseUser, userProfile } = useAuth();
  const { pendingIncoming, activeOutgoing } = useConnections();

  const [selectedOwnerId, setSelectedOwnerId] = useState('self');

  // Connected members whose schedule/reminders this user is authorized to view
  const viewableConnections = useMemo(
    () =>
      activeOutgoing.filter((conn) => {
        const p = sanitizePermissions(conn.permissions);
        return (
          p.viewReminderStatuses ||
          p.viewMedicines ||
          p.viewMedicineSchedules ||
          p.viewReminderHistory ||
          p.recordReminders
        );
      }),
    [activeOutgoing]
  );

  const isViewingSelf = selectedOwnerId === 'self';
  const activeConn = useMemo(
    () =>
      isViewingSelf
        ? null
        : viewableConnections.find((c) => (c.ownerId || c.patientId) === selectedOwnerId) || null,
    [isViewingSelf, viewableConnections, selectedOwnerId]
  );

  const effectiveTargetUid = isViewingSelf
    ? firebaseUser?.uid || null
    : activeConn
      ? selectedOwnerId
      : firebaseUser?.uid || null;

  const activePerms = sanitizePermissions(activeConn?.permissions);

  const {
    categorized: todayReminders,
    medicineMap,
    loading: remindersLoading,
  } = useReminders({
    targetUserId: effectiveTargetUid,
    canView: Boolean(effectiveTargetUid),
    canSync: isViewingSelf || activePerms.editMedicines,
    canRecord: isViewingSelf || activePerms.recordReminders,
  });

  const displayFullName = isViewingSelf
    ? userProfile?.fullName || firebaseUser?.displayName || 'Account'
    : activeConn?.ownerName || 'Connected User';

  const firstName = (userProfile?.fullName || firebaseUser?.displayName || 'there')
    .trim()
    .split(/\s+/)[0];

  const viewedFirstName = displayFullName.trim().split(/\s+/)[0];

  const todayFormatted = new Date().toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });

  const totalToday = todayReminders.stats.total;
  const takenToday = todayReminders.stats.taken;
  const upcomingToday = todayReminders.upcoming.length;
  const unconfirmedToday = todayReminders.dueNow.length + todayReminders.stats.skipped;
  const missedToday = todayReminders.stats.missed;
  const progressPct = totalToday > 0 ? Math.round((takenToday / totalToday) * 100) : 0;

  const orderedTodayList = useMemo(
    () => [
      ...todayReminders.dueNow,
      ...todayReminders.overdue,
      ...todayReminders.upcoming,
      ...todayReminders.completed,
    ],
    [todayReminders]
  );

  const renderStatusPill = (status) => {
    if (status === 'taken') {
      return (
        <span className="pill-soft-green">
          <CheckCircle2 size={12} />
          <span>Taken</span>
        </span>
      );
    }
    if (status === 'due') {
      return (
        <span className="pill-soft-yellow">
          <Clock size={12} />
          <span>Due Now</span>
        </span>
      );
    }
    if (status === 'missed') {
      return (
        <span className="pill-soft-red">
          <Clock size={12} />
          <span>Missed</span>
        </span>
      );
    }
    if (status === 'skipped') {
      return (
        <span className="pill-soft-yellow">
          <Clock size={12} />
          <span>Skipped</span>
        </span>
      );
    }
    return (
      <span className="pill-soft-yellow">
        <Clock size={12} />
        <span>Upcoming</span>
      </span>
    );
  };

  return (
    <div className="container" style={{ maxWidth: '880px' }}>
      {/* Clean Greeting Header */}
      <div className="home-greeting">
        <div>
          <h1>Hello, {firstName}</h1>
          <p className="home-greeting-date">{todayFormatted}</p>
        </div>

        <Link to="/medicines/new" className="btn btn-primary btn-sm">
          <PlusCircle size={16} />
          <span>Add Medicine</span>
        </Link>
      </div>

      {/* Only show pending request alert when there is actually a request waiting */}
      {pendingIncoming.length > 0 && (
        <div className="mb-2">
          <AlertBanner type="warning">
            <div className="flex-between" style={{ width: '100%' }}>
              <span>
                <strong>{pendingIncoming.length}</strong> family connection request
                {pendingIncoming.length > 1 ? 's' : ''} awaiting your approval.
              </span>
              <Link to="/connections" className="btn btn-primary btn-sm">
                Review
              </Link>
            </div>
          </AlertBanner>
        </div>
      )}

      {/* 1. Schedule Switcher Card (Soft Ice-Blue — Inspired by Sample UI) */}
      <section className="schedule-switcher-card mb-2" aria-label="Schedule switcher">
        <div className="flex-between">
          <div className="flex-row" style={{ gap: '0.85rem' }}>
            <div className="chat-avatar-wrap">
              {(isViewingSelf ? userProfile?.profileImage : activeConn?.ownerPhoto) ? (
                <img
                  src={isViewingSelf ? userProfile.profileImage : activeConn.ownerPhoto}
                  alt={displayFullName}
                  className="avatar avatar-sm"
                />
              ) : (
                <span className="avatar avatar-sm avatar-teal" aria-hidden="true">
                  {getInitials(displayFullName)}
                </span>
              )}
              <span className="presence-dot online" />
            </div>

            <div>
              <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--primary)' }}>
                {isViewingSelf ? 'Viewing My Schedule' : 'Viewing Connected Schedule'}
              </div>
              <div style={{ fontSize: '1.08rem', fontWeight: 800 }}>{displayFullName}</div>
            </div>
          </div>

          <Link
            to={isViewingSelf ? '/reminders' : `/connected/${selectedOwnerId}`}
            style={{ fontWeight: 700, fontSize: '0.92rem' }}
          >
            {isViewingSelf ? 'Reminders' : 'Workspace'}
          </Link>
        </div>

        <div className="switcher-pill-row" role="group" aria-label="Switch viewed schedule">
          <button
            type="button"
            className={`switcher-chip ${isViewingSelf ? 'active' : ''}`}
            onClick={() => setSelectedOwnerId('self')}
          >
            {isViewingSelf && <Check size={14} color="var(--primary)" />}
            <span>Myself</span>
          </button>

          {viewableConnections.map((conn) => {
            const ownerId = conn.ownerId || conn.patientId;
            const active = selectedOwnerId === ownerId;
            const shortName = (conn.ownerName || 'Member').trim().split(/\s+/)[0];
            return (
              <button
                key={ownerId}
                type="button"
                className={`switcher-chip ${active ? 'active' : ''}`}
                onClick={() => setSelectedOwnerId(ownerId)}
              >
                {active && <Check size={14} color="var(--primary)" />}
                <span>{shortName}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* 2. Daily Progress Card */}
      <section className="daily-progress-card mb-2" aria-label="Daily progress">
        <div className="flex-between">
          <div>
            <h2 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800 }}>
              {viewedFirstName}&apos;s Daily Progress
            </h2>
            <p className="text-muted text-sm" style={{ margin: '0.2rem 0 0' }}>
              {takenToday} of {totalToday} reminder{totalToday === 1 ? '' : 's'} completed
            </p>
          </div>
          <span className="progress-pct-pill">{progressPct}%</span>
        </div>

        <div className="progress-track">
          <div
            className="progress-fill"
            style={{
              width: `${progressPct}%`,
              background: progressPct >= 80 ? '#15803d' : 'var(--primary)',
            }}
          />
        </div>

        <div className="progress-metrics-4">
          <div>
            <div className="progress-metric-num" style={{ color: '#15803d' }}>
              {takenToday}
            </div>
            <div className="progress-metric-lbl">Taken</div>
          </div>
          <div>
            <div className="progress-metric-num" style={{ color: '#d97706' }}>
              {upcomingToday}
            </div>
            <div className="progress-metric-lbl">Upcoming</div>
          </div>
          <div>
            <div className="progress-metric-num" style={{ color: '#7c3aed' }}>
              {unconfirmedToday}
            </div>
            <div className="progress-metric-lbl">Unconfirmed</div>
          </div>
          <div>
            <div className="progress-metric-num" style={{ color: '#dc2626' }}>
              {missedToday}
            </div>
            <div className="progress-metric-lbl">Missed</div>
          </div>
        </div>
      </section>

      {/* 3. Quick Actions (2x2 Soft Pastel Tiles) */}
      <section className="mb-2" aria-label="Quick actions">
        <h2 style={{ margin: '0 0 0.75rem', fontSize: '1.15rem', fontWeight: 800 }}>
          Quick Actions
        </h2>
        <div className="quick-actions-grid">
          <Link to="/medicines/new" className="quick-action-tile qa-blue">
            <PlusCircle size={20} />
            <span>Add Medicine</span>
          </Link>
          <Link to="/reminders" className="quick-action-tile qa-mint">
            <CheckCircle2 size={20} />
            <span>Reminders</span>
          </Link>
          <Link to="/reports" className="quick-action-tile qa-green">
            <BarChart3 size={20} />
            <span>Reports</span>
          </Link>
          <Link to="/refills" className="quick-action-tile qa-rose">
            <Package size={20} />
            <span>Refills</span>
          </Link>
        </div>
      </section>

      {/* 4. Today's Medicines Timeline */}
      <section aria-label="Today's medicines">
        <div className="flex-between" style={{ marginBottom: '0.75rem' }}>
          <h2 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800 }}>
            Today&apos;s Medicines
          </h2>
          <Link to="/reminders" style={{ fontWeight: 700, fontSize: '0.92rem' }}>
            View All
          </Link>
        </div>

        {remindersLoading ? (
          <div className="card text-muted text-sm">Loading today&apos;s schedule...</div>
        ) : orderedTodayList.length === 0 ? (
          <div className="empty-state">
            <div style={{ fontWeight: 700, marginBottom: '0.25rem' }}>
              No medicines scheduled for today
            </div>
            <p className="text-muted text-sm" style={{ margin: '0 0 0.85rem' }}>
              Add a medicine with daily times to start receiving automatic reminders.
            </p>
            <Link to="/medicines/new" className="btn btn-primary btn-sm">
              Add Medicine
            </Link>
          </div>
        ) : (
          <div className="form-stack" style={{ gap: '0.7rem' }}>
            {orderedTodayList.slice(0, 8).map((rem) => {
              const med = medicineMap[rem.medicineId] || null;
              const { time, period } = split12HourTime(rem.scheduledTime || '08:00');
              const subtitleParts = [
                med?.strength,
                med?.dosageInstructions,
                med?.specialInstructions,
              ].filter(Boolean);

              return (
                <Link
                  key={rem.docId || rem.reminderId}
                  to={isViewingSelf ? '/reminders' : `/connected/${selectedOwnerId}`}
                  className="med-timeline-card"
                >
                  <div className="med-time-box">
                    <span className="med-time-main">{time}</span>
                    {period && <span className="med-time-ampm">{period}</span>}
                  </div>

                  <div className="med-timeline-body">
                    <div className="med-timeline-title">
                      {med?.medicineName || 'Scheduled Medicine'}
                    </div>
                    <div className="med-timeline-sub">
                      {subtitleParts.join(' · ') || 'Scheduled dose'}
                    </div>
                    <div className="med-timeline-pills">
                      {renderStatusPill(rem.effectiveStatus || rem.status)}
                      <span className="pill-soft-teal">
                        <Cloud size={12} />
                        <span>Synced</span>
                      </span>
                    </div>
                  </div>

                  <ChevronRight size={18} color="var(--text-muted)" />
                </Link>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
