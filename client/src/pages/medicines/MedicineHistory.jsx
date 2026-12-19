import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileText,
  History,
  Lock,
  RefreshCw,
  SkipForward,
  User,
  Users,
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertBanner } from '../../components/common/AlertBanner';
import { StatusBadge } from '../../components/common/StatusBadge';
import { useAuth } from '../../hooks/useAuth';
import { useConnections } from '../../hooks/useConnections';
import { useReminders } from '../../hooks/useReminders';
import { fetchAuditLogsForPatient } from '../../services/medicineAuditService';
import {
  computeAdherenceReport,
  computeDailyHistory,
  computeMonthlyHistory,
  computeWeeklyHistory,
} from '../../utils/adherenceEngine';
import { buildMutualFamilyMembers } from '../../utils/familyConnections';
import { AUDIT_ACTION_LABELS, formatTime12Hour } from '../../utils/medicineValidation';
import { formatDateValue } from '../../utils/patientValidation';
import { addDaysToIsoDate, formatReminderClockTime } from '../../utils/reminderEngine';
import { sanitizePermissions } from '../../utils/validation';

const WEEKDAY_HEADERS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function formatPct(pct) {
  return pct === null || pct === undefined ? '—' : `${pct}%`;
}

export function MedicineHistoryPage() {
  const [searchParams] = useSearchParams();
  const { firebaseUser, userProfile } = useAuth();
  const { activeIncoming, activeOutgoing } = useConnections();

  const requestedOwner = searchParams.get('ownerId') || '';
  const [selectedOwnerId, setSelectedOwnerId] = useState('self');
  const [activeTab, setActiveTab] = useState('daily'); // daily | weekly | monthly | reports | audit
  const [selectedDate, setSelectedDate] = useState('');
  const [weekEndDate, setWeekEndDate] = useState('');
  const [monthCursor, setMonthCursor] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() + 1 };
  });
  const [medicineFilter, setMedicineFilter] = useState('all');
  const [auditLogs, setAuditLogs] = useState([]);
  const [auditLoading, setAuditLoading] = useState(false);

  // Connected family members who granted viewReminderHistory or viewAdherenceStats (mutual)
  const accessibleConnections = useMemo(
    () =>
      buildMutualFamilyMembers({
        activeIncoming,
        activeOutgoing,
        currentUid: firebaseUser?.uid || '',
      })
        .filter((m) => m.canViewHistory || m.canViewAdherence)
        .map((m) => ({
          ownerId: m.uid,
          patientId: m.uid,
          ownerName: m.name,
          permissions: m.permissions,
        })),
    [activeIncoming, activeOutgoing, firebaseUser?.uid]
  );

  // Respect ?ownerId=... query parameter once connections load
  useEffect(() => {
    if (!requestedOwner) return;
    const match = accessibleConnections.find(
      (c) => (c.ownerId || c.patientId) === requestedOwner
    );
    if (match) {
      setSelectedOwnerId(requestedOwner);
    }
  }, [requestedOwner, accessibleConnections]);

  const isOwnWorkspace = selectedOwnerId === 'self';
  const currentConnection = useMemo(
    () =>
      isOwnWorkspace
        ? null
        : accessibleConnections.find((c) => (c.ownerId || c.patientId) === selectedOwnerId) || null,
    [isOwnWorkspace, accessibleConnections, selectedOwnerId]
  );

  // Immediately fall back if access was revoked in real time
  useEffect(() => {
    if (!isOwnWorkspace && !currentConnection && activeOutgoing.length >= 0) {
      // Keep selectedOwnerId if still loading, or display Access Revoked below
    }
  }, [isOwnWorkspace, currentConnection, activeOutgoing]);

  const activePerms = sanitizePermissions(currentConnection?.permissions);
  const canViewHistory = isOwnWorkspace || activePerms.viewReminderHistory;
  const canViewAdherence = isOwnWorkspace || activePerms.viewAdherenceStats;
  const targetUserId = isOwnWorkspace ? firebaseUser?.uid : currentConnection ? selectedOwnerId : null;

  const {
    medicines,
    medicineMap,
    reminders,
    preferences,
    todayLocalDate,
    nowMs,
    loading,
    error,
    syncNow,
  } = useReminders({
    targetUserId,
    canView: Boolean(targetUserId && (canViewHistory || canViewAdherence)),
    canSync: isOwnWorkspace,
    canRecord: false,
  });

  useEffect(() => {
    if (!targetUserId || !canViewHistory) {
      setAuditLogs([]);
      return;
    }
    setAuditLoading(true);
    fetchAuditLogsForPatient(targetUserId)
      .then(setAuditLogs)
      .catch(() => setAuditLogs([]))
      .finally(() => setAuditLoading(false));
  }, [targetUserId, canViewHistory]);

  const activeDailyDate = selectedDate || todayLocalDate;
  const activeWeekEnd = weekEndDate || todayLocalDate;

  const daily = useMemo(
    () =>
      computeDailyHistory(reminders, medicineMap, {
        localDate: activeDailyDate,
        medicineId: medicineFilter,
        nowMs,
        missedWindowMinutes: preferences.missedWindowMinutes,
      }),
    [reminders, medicineMap, activeDailyDate, medicineFilter, nowMs, preferences.missedWindowMinutes]
  );

  const weekly = useMemo(
    () =>
      computeWeeklyHistory(reminders, medicineMap, {
        endDateIso: activeWeekEnd,
        medicineId: medicineFilter,
        nowMs,
        missedWindowMinutes: preferences.missedWindowMinutes,
      }),
    [reminders, medicineMap, activeWeekEnd, medicineFilter, nowMs, preferences.missedWindowMinutes]
  );

  const monthly = useMemo(
    () =>
      computeMonthlyHistory(reminders, medicineMap, {
        year: monthCursor.year,
        month: monthCursor.month,
        medicineId: medicineFilter,
        nowMs,
        missedWindowMinutes: preferences.missedWindowMinutes,
      }),
    [reminders, medicineMap, monthCursor, medicineFilter, nowMs, preferences.missedWindowMinutes]
  );

  const report = useMemo(
    () =>
      computeAdherenceReport(reminders, medicineMap, {
        todayIso: todayLocalDate,
        nowMs,
        missedWindowMinutes: preferences.missedWindowMinutes,
      }),
    [reminders, medicineMap, todayLocalDate, nowMs, preferences.missedWindowMinutes]
  );

  const shiftMonth = (delta) => {
    setMonthCursor((prev) => {
      let nextMonth = prev.month + delta;
      let nextYear = prev.year;
      if (nextMonth < 1) {
        nextMonth = 12;
        nextYear -= 1;
      } else if (nextMonth > 12) {
        nextMonth = 1;
        nextYear += 1;
      }
      return { year: nextYear, month: nextMonth };
    });
  };

  const monthLabel = new Date(Date.UTC(monthCursor.year, monthCursor.month - 1, 1)).toLocaleDateString(
    undefined,
    { month: 'long', year: 'numeric', timeZone: 'UTC' }
  );

  return (
    <div className="container">
      <div className="page-header">
        <div>
          <div className="flex-row" style={{ gap: '0.5rem' }}>
            <History size={24} color="var(--primary)" />
            <h1 className="page-title">Medicine Tracking, History &amp; Adherence</h1>
          </div>
          <p className="page-subtitle">
            Review Daily, Weekly, and Monthly medicine history, completion statistics, and audit
            logs. Historical records are preserved even after medicines are completed or
            discontinued.
          </p>
        </div>

        <div className="flex-row">
          {isOwnWorkspace && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={syncNow}>
              <RefreshCw size={15} />
              <span>Sync</span>
            </button>
          )}
          <Link to="/reports" className="btn btn-secondary btn-sm">
            <BarChart3 size={15} />
            <span>Analytics &amp; Export</span>
          </Link>
          <Link to="/reminders" className="btn btn-primary btn-sm">
            Open Reminders
          </Link>
        </div>
      </div>

      {/* Workspace Switcher */}
      <div className="workspace-switcher" role="group" aria-label="Choose history profile">
        <span className="text-sm text-muted" style={{ fontWeight: 600 }}>
          Viewing:
        </span>
        <button
          type="button"
          className={`tag-pill-btn ${isOwnWorkspace ? 'active' : ''}`}
          onClick={() => {
            setSelectedOwnerId('self');
            setMedicineFilter('all');
          }}
        >
          <User size={15} />
          <span>{userProfile?.fullName || 'My History'} (Me)</span>
        </button>

        {accessibleConnections.map((conn) => {
          const ownerId = conn.ownerId || conn.patientId;
          const active = selectedOwnerId === ownerId;
          return (
            <button
              key={ownerId}
              type="button"
              className={`tag-pill-btn ${active ? 'active' : ''}`}
              onClick={() => {
                setSelectedOwnerId(ownerId);
                setMedicineFilter('all');
              }}
            >
              <Users size={15} />
              <span>{conn.ownerName || 'Connected User'}</span>
            </button>
          );
        })}
      </div>

      {!isOwnWorkspace && !currentConnection && (
        <div className="mb-2">
          <AlertBanner type="warning">
            Access to this connected user&apos;s medicine history has been revoked or is no longer
            authorized.
          </AlertBanner>
        </div>
      )}

      {error && (
        <div className="mb-2">
          <AlertBanner type="danger">{error}</AlertBanner>
        </div>
      )}

      {/* Tabs & Medicine Filter */}
      <div className="flex-between mb-2">
        <div className="reminder-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'daily'}
            className={`reminder-tab-btn ${activeTab === 'daily' ? 'active' : ''}`}
            onClick={() => setActiveTab('daily')}
          >
            <Clock size={15} />
            <span>Daily</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'weekly'}
            className={`reminder-tab-btn ${activeTab === 'weekly' ? 'active' : ''}`}
            onClick={() => setActiveTab('weekly')}
          >
            <Calendar size={15} />
            <span>Weekly</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'monthly'}
            className={`reminder-tab-btn ${activeTab === 'monthly' ? 'active' : ''}`}
            onClick={() => setActiveTab('monthly')}
          >
            <Calendar size={15} />
            <span>Monthly</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'reports'}
            className={`reminder-tab-btn ${activeTab === 'reports' ? 'active' : ''}`}
            onClick={() => setActiveTab('reports')}
          >
            <BarChart3 size={15} />
            <span>Adherence Reports</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'audit'}
            className={`reminder-tab-btn ${activeTab === 'audit' ? 'active' : ''}`}
            onClick={() => setActiveTab('audit')}
          >
            <FileText size={15} />
            <span>Audit Log</span>
          </button>
        </div>

        {activeTab !== 'audit' && activeTab !== 'reports' && (
          <select
            aria-label="Filter by medicine"
            className="select"
            style={{ width: 'auto', minWidth: '210px' }}
            value={medicineFilter}
            onChange={(e) => setMedicineFilter(e.target.value)}
          >
            <option value="all">All Medicines (Including Past)</option>
            {medicines.map((m) => (
              <option key={m.docId || m.medicineId} value={m.docId || m.medicineId}>
                {m.medicineName} ({m.strength}){m.status !== 'active' ? ` [${m.status}]` : ''}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* DAILY HISTORY TAB */}
      {activeTab === 'daily' && (
        <div className="form-stack">
          {!canViewHistory ? (
            <div className="card flex-row text-muted">
              <Lock size={17} />
              <span>Medicine history visibility is denied by this user.</span>
            </div>
          ) : (
            <>
              <div className="flex-between">
                <h2 style={{ margin: 0, fontSize: '1.18rem' }}>
                  Daily History · {activeDailyDate}
                </h2>
                <div className="flex-row" style={{ gap: '0.4rem' }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    aria-label="Previous day"
                    onClick={() => setSelectedDate(addDaysToIsoDate(activeDailyDate, -1))}
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <input
                    type="date"
                    aria-label="Choose history date"
                    className="input"
                    style={{ width: 'auto', minHeight: '36px' }}
                    value={activeDailyDate}
                    onChange={(e) => setSelectedDate(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    aria-label="Next day"
                    onClick={() => setSelectedDate(addDaysToIsoDate(activeDailyDate, 1))}
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>
              </div>

              <div className="stats-grid-5">
                <div className="stat-card">
                  <div>
                    <div className="stat-label">Scheduled</div>
                    <div className="stat-value">{daily.stats.totalScheduled}</div>
                  </div>
                  <Clock size={20} color="var(--primary)" />
                </div>
                <div className="stat-card">
                  <div>
                    <div className="stat-label">Taken</div>
                    <div className="stat-value">{daily.stats.taken}</div>
                  </div>
                  <CheckCircle2 size={20} color="#15803d" />
                </div>
                <div className="stat-card">
                  <div>
                    <div className="stat-label">Skipped</div>
                    <div className="stat-value">{daily.stats.skipped}</div>
                  </div>
                  <SkipForward size={20} color="#64748b" />
                </div>
                <div className="stat-card">
                  <div>
                    <div className="stat-label">Missed</div>
                    <div className="stat-value">{daily.stats.missed}</div>
                  </div>
                  <AlertTriangle size={20} color="#b91c1c" />
                </div>
                <div className="stat-card">
                  <div>
                    <div className="stat-label">Completion</div>
                    <div className="stat-value">{formatPct(daily.stats.completionPercent)}</div>
                  </div>
                  <BarChart3 size={20} color="var(--primary)" />
                </div>
              </div>

              <div className="card">
                {loading ? (
                  <div className="text-muted text-sm">Loading daily medicine history...</div>
                ) : daily.rows.length === 0 ? (
                  <div className="section-subcard text-muted text-sm">
                    No reminder records found for {activeDailyDate}.
                  </div>
                ) : (
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Medicine</th>
                          <th>Dosage</th>
                          <th>Scheduled</th>
                          <th>Actual Confirmation</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {daily.rows.map((row) => (
                          <tr key={row.docId || row.reminderId}>
                            <td>
                              <strong>{row.medicineName}</strong>
                              {row.medicineStrength ? ` (${row.medicineStrength})` : ''}
                              {row.medicineStatus !== 'active' && (
                                <span className="badge badge-neutral" style={{ marginLeft: '0.4rem' }}>
                                  {row.medicineStatus}
                                </span>
                              )}
                            </td>
                            <td>{row.dosageInstructions || '—'}</td>
                            <td>{formatTime12Hour(row.scheduledTime)}</td>
                            <td>
                              {row.confirmationTimeMs
                                ? formatReminderClockTime(row.confirmationTimeMs, row.timezone)
                                : '—'}
                              {row.skipReason ? ` · ${row.skipReason}` : ''}
                              {row.notes ? ` · ${row.notes}` : ''}
                            </td>
                            <td>
                              <StatusBadge status={row.effectiveStatus} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* WEEKLY HISTORY TAB */}
      {activeTab === 'weekly' && (
        <div className="form-stack">
          {!canViewHistory && !canViewAdherence ? (
            <div className="card flex-row text-muted">
              <Lock size={17} />
              <span>Weekly history visibility is denied by this user.</span>
            </div>
          ) : (
            <>
              <div className="flex-between">
                <h2 style={{ margin: 0, fontSize: '1.18rem' }}>
                  Weekly History · {weekly.startDateIso} to {weekly.endDateIso}
                </h2>
                <div className="flex-row" style={{ gap: '0.4rem' }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setWeekEndDate(addDaysToIsoDate(activeWeekEnd, -7))}
                  >
                    <ChevronLeft size={16} />
                    <span>Prev 7 Days</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setWeekEndDate(addDaysToIsoDate(activeWeekEnd, 7))}
                  >
                    <span>Next 7 Days</span>
                    <ChevronRight size={16} />
                  </button>
                </div>
              </div>

              <div className="stats-grid-5">
                <div className="stat-card">
                  <div>
                    <div className="stat-label">Weekly Scheduled</div>
                    <div className="stat-value">{weekly.stats.totalScheduled}</div>
                  </div>
                </div>
                <div className="stat-card">
                  <div>
                    <div className="stat-label">Taken</div>
                    <div className="stat-value">{weekly.stats.taken}</div>
                  </div>
                </div>
                <div className="stat-card">
                  <div>
                    <div className="stat-label">Skipped</div>
                    <div className="stat-value">{weekly.stats.skipped}</div>
                  </div>
                </div>
                <div className="stat-card">
                  <div>
                    <div className="stat-label">Missed</div>
                    <div className="stat-value">{weekly.stats.missed}</div>
                  </div>
                </div>
                <div className="stat-card">
                  <div>
                    <div className="stat-label">Weekly Completion</div>
                    <div className="stat-value">{formatPct(weekly.stats.completionPercent)}</div>
                  </div>
                </div>
              </div>

              {/* 7-Day Visual Bar Overview */}
              <div className="card">
                <h3 style={{ margin: '0 0 0.85rem', fontSize: '1.05rem' }}>
                  Daily Completion Trend (Click any day to open Daily Details)
                </h3>
                <div className="weekly-bar-grid">
                  {weekly.days.map((d) => {
                    const heightPct = d.stats.completionPercent ?? 0;
                    return (
                      <button
                        key={d.localDate}
                        type="button"
                        className="weekly-bar-col"
                        onClick={() => {
                          setSelectedDate(d.localDate);
                          setActiveTab('daily');
                        }}
                      >
                        <strong className="text-sm">{formatPct(d.stats.completionPercent)}</strong>
                        <div className="weekly-bar-track" aria-hidden="true">
                          <div
                            className={`weekly-bar-fill level-${d.indicator}`}
                            style={{ height: `${heightPct}%` }}
                          />
                        </div>
                        <div style={{ fontWeight: 700, fontSize: '0.85rem' }}>{d.weekday}</div>
                        <div className="text-muted text-sm">{d.localDate.slice(5)}</div>
                        <div className="text-muted" style={{ fontSize: '0.74rem' }}>
                          {d.stats.taken}T · {d.stats.skipped}S · {d.stats.missed}M
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Medicine-Specific Weekly Breakdown */}
              <div className="card">
                <h3 style={{ margin: '0 0 0.75rem', fontSize: '1.05rem' }}>
                  Medicine-Specific Weekly Summary
                </h3>
                {weekly.medicineBreakdown.length === 0 ? (
                  <div className="section-subcard text-muted text-sm">
                    No reminders recorded during this 7-day period.
                  </div>
                ) : (
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Medicine</th>
                          <th>Eligible</th>
                          <th>Taken</th>
                          <th>Skipped</th>
                          <th>Missed</th>
                          <th>Completion %</th>
                        </tr>
                      </thead>
                      <tbody>
                        {weekly.medicineBreakdown.map((m) => (
                          <tr key={m.medicineId}>
                            <td>
                              <strong>{m.medicineName}</strong>{' '}
                              <span className="text-muted text-sm">{m.strength}</span>
                            </td>
                            <td>{m.eligibleCount}</td>
                            <td>{m.taken}</td>
                            <td>{m.skipped}</td>
                            <td>{m.missed}</td>
                            <td>
                              <strong>{formatPct(m.completionPercent)}</strong>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* MONTHLY CALENDAR HISTORY TAB */}
      {activeTab === 'monthly' && (
        <div className="form-stack">
          {!canViewHistory && !canViewAdherence ? (
            <div className="card flex-row text-muted">
              <Lock size={17} />
              <span>Monthly history visibility is denied by this user.</span>
            </div>
          ) : (
            <>
              <div className="flex-between">
                <h2 style={{ margin: 0, fontSize: '1.18rem' }}>
                  Monthly Calendar · {monthLabel}
                </h2>
                <div className="flex-row" style={{ gap: '0.4rem' }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => shiftMonth(-1)}
                  >
                    <ChevronLeft size={16} />
                    <span>Prev Month</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => shiftMonth(1)}
                  >
                    <span>Next Month</span>
                    <ChevronRight size={16} />
                  </button>
                </div>
              </div>

              <div className="stats-grid-5">
                <div className="stat-card">
                  <div>
                    <div className="stat-label">Monthly Scheduled</div>
                    <div className="stat-value">{monthly.stats.totalScheduled}</div>
                  </div>
                </div>
                <div className="stat-card">
                  <div>
                    <div className="stat-label">Taken</div>
                    <div className="stat-value">{monthly.stats.taken}</div>
                  </div>
                </div>
                <div className="stat-card">
                  <div>
                    <div className="stat-label">Skipped</div>
                    <div className="stat-value">{monthly.stats.skipped}</div>
                  </div>
                </div>
                <div className="stat-card">
                  <div>
                    <div className="stat-label">Missed</div>
                    <div className="stat-value">{monthly.stats.missed}</div>
                  </div>
                </div>
                <div className="stat-card">
                  <div>
                    <div className="stat-label">Monthly Completion</div>
                    <div className="stat-value">{formatPct(monthly.stats.completionPercent)}</div>
                  </div>
                </div>
              </div>

              <div className="card">
                <div className="flex-between mb-1">
                  <span className="text-sm text-muted">
                    Click any calendar date to inspect individual reminders for that day.
                  </span>
                  <div className="flex-row text-sm" style={{ gap: '0.4rem' }}>
                    <span className="badge badge-success">80%+</span>
                    <span className="badge badge-warning">40–79%</span>
                    <span className="badge badge-danger">&lt;40%</span>
                  </div>
                </div>

                <div className="calendar-grid-7">
                  {WEEKDAY_HEADERS.map((wd) => (
                    <div key={wd} className="calendar-weekday-head">
                      {wd}
                    </div>
                  ))}
                  {monthly.calendarCells.map((cell) =>
                    cell.isPadding ? (
                      <div key={cell.key} className="calendar-cell padding" aria-hidden="true" />
                    ) : (
                      <button
                        key={cell.key}
                        type="button"
                        className={`calendar-cell level-${cell.indicator}`}
                        onClick={() => {
                          setSelectedDate(cell.localDate);
                          setActiveTab('daily');
                        }}
                      >
                        <strong style={{ fontSize: '0.88rem' }}>{cell.dayNumber}</strong>
                        {cell.stats.totalScheduled > 0 ? (
                          <div>
                            <div style={{ fontWeight: 700, fontSize: '0.82rem' }}>
                              {formatPct(cell.stats.completionPercent)}
                            </div>
                            <div className="text-muted" style={{ fontSize: '0.7rem' }}>
                              {cell.stats.taken}/{cell.stats.eligibleCount || cell.stats.totalScheduled}
                            </div>
                          </div>
                        ) : (
                          <span className="text-muted" style={{ fontSize: '0.72rem' }}>
                            —
                          </span>
                        )}
                      </button>
                    )
                  )}
                </div>
              </div>

              <div className="card">
                <h3 style={{ margin: '0 0 0.75rem', fontSize: '1.05rem' }}>
                  Medicine-Specific Monthly Performance
                </h3>
                {monthly.medicineBreakdown.length === 0 ? (
                  <div className="section-subcard text-muted text-sm">
                    No reminders recorded in {monthLabel}.
                  </div>
                ) : (
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Medicine</th>
                          <th>Eligible</th>
                          <th>Taken</th>
                          <th>Skipped</th>
                          <th>Missed</th>
                          <th>Completion %</th>
                        </tr>
                      </thead>
                      <tbody>
                        {monthly.medicineBreakdown.map((m) => (
                          <tr key={m.medicineId}>
                            <td>
                              <strong>{m.medicineName}</strong>{' '}
                              <span className="text-muted text-sm">{m.strength}</span>
                            </td>
                            <td>{m.eligibleCount}</td>
                            <td>{m.taken}</td>
                            <td>{m.skipped}</td>
                            <td>{m.missed}</td>
                            <td>
                              <strong>{formatPct(m.completionPercent)}</strong>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* ADHERENCE REPORTS TAB */}
      {activeTab === 'reports' && (
        <div className="form-stack">
          {!canViewAdherence ? (
            <div className="card flex-row text-muted">
              <Lock size={17} />
              <span>
                Adherence statistics are denied by this user. Ask them to enable{' '}
                <strong>View adherence statistics</strong> in Connections.
              </span>
            </div>
          ) : (
            <>
              <AlertBanner type="info">
                <strong>Tracking Summary Only:</strong> Completion Percentage = (Taken Reminders ÷
                Eligible Scheduled Reminders) × 100, excluding cancelled or unelapsed future
                reminders. These reports summarize recorded reminder activity and do not provide
                medical diagnoses or treatment advice.
              </AlertBanner>

              <div className="stats-grid">
                <div className="stat-card">
                  <div>
                    <div className="stat-label">Overall Completion</div>
                    <div className="stat-value">{formatPct(report.overall.completionPercent)}</div>
                    <div className="text-muted text-sm">
                      {report.overall.taken} of {report.overall.eligibleCount} eligible
                    </div>
                  </div>
                  <BarChart3 size={22} color="var(--primary)" />
                </div>

                <div className="stat-card">
                  <div>
                    <div className="stat-label">Last 7 Days</div>
                    <div className="stat-value">
                      {formatPct(report.weekly.stats.completionPercent)}
                    </div>
                    <div className="text-muted text-sm">
                      {report.weekly.stats.taken} Taken · {report.weekly.stats.missed} Missed
                    </div>
                  </div>
                  <Calendar size={22} color="#15803d" />
                </div>

                <div className="stat-card">
                  <div>
                    <div className="stat-label">Last 30 Days</div>
                    <div className="stat-value">
                      {formatPct(report.last30Stats.completionPercent)}
                    </div>
                    <div className="text-muted text-sm">
                      {report.last30Stats.taken} Taken · {report.last30Stats.skipped} Skipped
                    </div>
                  </div>
                  <CheckCircle2 size={22} color="#0369a1" />
                </div>

                <div className="stat-card">
                  <div>
                    <div className="stat-label">Skipped vs Missed (All)</div>
                    <div className="stat-value">
                      {report.overall.skipped} / {report.overall.missed}
                    </div>
                    <div className="text-muted text-sm">Clearly separated counts</div>
                  </div>
                  <AlertTriangle size={22} color="#d97706" />
                </div>
              </div>

              <div className="card">
                <h2 className="card-title">Medicine-Specific Performance</h2>
                {report.medicineBreakdown.length === 0 ? (
                  <div className="section-subcard text-muted text-sm">
                    No tracked reminder history available yet.
                  </div>
                ) : (
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Medicine</th>
                          <th>Status</th>
                          <th>Eligible</th>
                          <th>Taken</th>
                          <th>Skipped</th>
                          <th>Missed</th>
                          <th>Completion %</th>
                        </tr>
                      </thead>
                      <tbody>
                        {report.medicineBreakdown.map((m) => (
                          <tr key={m.medicineId}>
                            <td>
                              <Link to={`/medicines/${m.medicineId}`} style={{ fontWeight: 700 }}>
                                {m.medicineName}
                              </Link>{' '}
                              <span className="text-muted text-sm">{m.strength}</span>
                            </td>
                            <td>
                              <StatusBadge status={m.medicineStatus} />
                            </td>
                            <td>{m.eligibleCount}</td>
                            <td>{m.taken}</td>
                            <td>{m.skipped}</td>
                            <td>{m.missed}</td>
                            <td>
                              <strong>{formatPct(m.completionPercent)}</strong>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="dashboard-grid">
                <div className="card">
                  <h3 style={{ margin: '0 0 0.75rem', fontSize: '1.05rem' }}>
                    Recent Skipped Reminders ({report.skippedSummary.length})
                  </h3>
                  {report.skippedSummary.length === 0 ? (
                    <div className="section-subcard text-muted text-sm">No skipped doses recorded.</div>
                  ) : (
                    <div className="form-stack">
                      {report.skippedSummary.map((r) => (
                        <div key={r.docId || r.reminderId} className="section-subcard flex-between">
                          <div>
                            <strong>{r.medicineName}</strong>
                            <div className="text-muted text-sm">
                              {r.localDate} · {formatTime12Hour(r.scheduledTime)}
                              {r.skipReason ? ` · ${r.skipReason}` : ''}
                            </div>
                          </div>
                          <StatusBadge status="skipped" />
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="card">
                  <h3 style={{ margin: '0 0 0.75rem', fontSize: '1.05rem' }}>
                    Recent Missed Reminders ({report.missedSummary.length})
                  </h3>
                  {report.missedSummary.length === 0 ? (
                    <div className="section-subcard text-muted text-sm">No missed doses recorded.</div>
                  ) : (
                    <div className="form-stack">
                      {report.missedSummary.map((r) => (
                        <div key={r.docId || r.reminderId} className="section-subcard flex-between">
                          <div>
                            <strong>{r.medicineName}</strong>
                            <div className="text-muted text-sm">
                              {r.localDate} · {formatTime12Hour(r.scheduledTime)}
                            </div>
                          </div>
                          <StatusBadge status="missed" />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* IMMUTABLE AUDIT LOG TAB (Preserved Category 3/4 functionality) */}
      {activeTab === 'audit' && (
        <div className="card form-stack">
          <div className="card-top">
            <div>
              <h2 className="card-title">Medicine &amp; Schedule Audit Log</h2>
              <p className="card-subtitle">
                Immutable history of medicine creations, updates, schedules, completions, and
                discontinuations.
              </p>
            </div>
            <span className="badge badge-info">
              <Lock size={13} /> Immutable
            </span>
          </div>

          {!canViewHistory ? (
            <div className="section-subcard text-muted text-sm flex-row">
              <Lock size={16} />
              <span>Audit log visibility is denied by this user.</span>
            </div>
          ) : auditLoading ? (
            <div className="text-muted text-sm">Loading audit records...</div>
          ) : auditLogs.length === 0 ? (
            <div className="section-subcard text-muted text-sm">
              No medicine or schedule audit records yet.
            </div>
          ) : (
            <div className="form-stack">
              {auditLogs.map((log) => (
                <article key={log.id || log.logId} className="section-subcard flex-between">
                  <div>
                    <strong>{log.summary || AUDIT_ACTION_LABELS[log.actionType]}</strong>
                    <div className="text-muted text-sm">
                      <Link to={`/medicines/${log.medicineId}`}>
                        <code>{log.medicineId}</code>
                      </Link>{' '}
                      · {formatDateValue(log.timestamp, true)}
                    </div>
                  </div>
                  <StatusBadge
                    status={
                      log.actionType?.includes('discontinued')
                        ? 'discontinued'
                        : log.actionType?.includes('completed')
                          ? 'completed'
                          : 'active'
                    }
                  />
                </article>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
