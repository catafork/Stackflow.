import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Lock,
  Package,
  Pill,
  Printer,
  User,
  Users,
} from 'lucide-react';
import {
  AdherenceTrendLineChart,
  DailyActivityBarChart,
  MedicineComparisonChart,
  RefillStatusChart,
  TakenSkippedMissedDoughnut,
} from '../../components/analytics/AnalyticsCharts';
import { ConnectedCareOverview } from '../../components/analytics/ConnectedCareOverview';
import { DateRangeFilter } from '../../components/analytics/DateRangeFilter';
import { AlertBanner } from '../../components/common/AlertBanner';
import { StatusBadge } from '../../components/common/StatusBadge';
import { usePreferences } from '../../context/PreferencesContext';
import { useAuth } from '../../hooks/useAuth';
import { useConnections } from '../../hooks/useConnections';
import { useInventory } from '../../hooks/useInventory';
import { useReminders } from '../../hooks/useReminders';
import {
  computeDailyHistory,
  computeMonthlyHistory,
  computeRangeAnalytics,
  computeWeeklyHistory,
  resolveDateRangePreset,
} from '../../utils/analyticsEngine';
import { buildMutualFamilyMembers } from '../../utils/familyConnections';
import { formatTime12Hour } from '../../utils/medicineValidation';
import { addDaysToIsoDate, formatReminderClockTime } from '../../utils/reminderEngine';
import {
  buildAuthorizedReportCsv,
  downloadCsvReport,
  openPrintablePdfReport,
} from '../../utils/reportExport';
import { sanitizePermissions } from '../../utils/validation';

const WEEKDAY_HEADERS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function ReportsPage() {
  const [searchParams] = useSearchParams();
  const { firebaseUser, userProfile } = useAuth();
  const { t } = usePreferences();
  const { activeIncoming, activeOutgoing } = useConnections();

  const requestedOwner = searchParams.get('ownerId') || '';
  const requestedTab = searchParams.get('tab') || '';
  const [selectedOwnerId, setSelectedOwnerId] = useState('self');
  const [activeTab, setActiveTab] = useState(
    ['overview', 'daily', 'weekly', 'monthly', 'connected'].includes(requestedTab)
      ? requestedTab
      : 'overview'
  ); // overview | daily | weekly | monthly | connected

  // Reusable date range filter state
  const [rangePreset, setRangePreset] = useState('this_week');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');

  // Report-specific date cursors
  const [dailyDate, setDailyDate] = useState('');
  const [weekEndDate, setWeekEndDate] = useState('');
  const [monthCursor, setMonthCursor] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() + 1 };
  });

  const [exportNotice, setExportNotice] = useState('');
  const [exportError, setExportError] = useState('');

  const accessibleFamily = useMemo(
    () =>
      buildMutualFamilyMembers({
        activeIncoming,
        activeOutgoing,
        currentUid: firebaseUser?.uid || '',
      }).filter((m) => m.canViewReports || m.canViewRefills || m.canViewMedicines),
    [activeIncoming, activeOutgoing, firebaseUser?.uid]
  );

  useEffect(() => {
    if (['overview', 'daily', 'weekly', 'monthly', 'connected'].includes(requestedTab)) {
      setActiveTab(requestedTab);
    }
  }, [requestedTab]);

  useEffect(() => {
    if (!requestedOwner) return;
    const found = accessibleFamily.find((m) => m.uid === requestedOwner);
    if (found) setSelectedOwnerId(requestedOwner);
  }, [requestedOwner, accessibleFamily]);

  const isOwnWorkspace = selectedOwnerId === 'self';
  const currentMember = useMemo(
    () =>
      isOwnWorkspace
        ? null
        : accessibleFamily.find((m) => m.uid === selectedOwnerId) || null,
    [isOwnWorkspace, accessibleFamily, selectedOwnerId]
  );

  const perms = sanitizePermissions(currentMember?.permissions);
  const canViewAdherence =
    isOwnWorkspace || Boolean(currentMember?.canViewAdherence || perms.viewMedicines);
  const canViewHistory =
    isOwnWorkspace || Boolean(currentMember?.canViewHistory || perms.viewMedicines);
  const canViewRefills = isOwnWorkspace || Boolean(currentMember?.canViewRefills);
  const canExport = isOwnWorkspace || Boolean(currentMember?.canExportReports);

  const targetUserId = isOwnWorkspace ? firebaseUser?.uid : currentMember ? selectedOwnerId : null;
  const subjectName = isOwnWorkspace
    ? userProfile?.fullName || 'My Reports'
    : currentMember?.name || 'Connected User';

  const {
    medicines,
    medicineMap,
    reminders,
    preferences,
    todayLocalDate,
    nowMs,
    loading,
    error,
  } = useReminders({
    targetUserId,
    canView: Boolean(targetUserId && (canViewAdherence || canViewHistory)),
    canSync: isOwnWorkspace,
    canRecord: false,
  });

  const { projectedInventory } = useInventory({
    targetUserId,
    canView: Boolean(targetUserId && canViewRefills),
    timezone: preferences.timezone,
  });

  const resolvedRange = useMemo(
    () =>
      resolveDateRangePreset(rangePreset, todayLocalDate, {
        customStart,
        customEnd,
      }),
    [rangePreset, todayLocalDate, customStart, customEnd]
  );

  const analytics = useMemo(
    () =>
      computeRangeAnalytics({
        reminders,
        medicines,
        projectedInventory: canViewRefills ? projectedInventory : [],
        startDate: resolvedRange.startDate,
        endDate: resolvedRange.endDate,
        nowMs,
        missedWindowMinutes: preferences.missedWindowMinutes,
      }),
    [
      reminders,
      medicines,
      projectedInventory,
      canViewRefills,
      resolvedRange,
      nowMs,
      preferences.missedWindowMinutes,
    ]
  );

  const activeDailyDate = dailyDate || todayLocalDate;
  const activeWeekEnd = weekEndDate || todayLocalDate;

  const dailyReport = useMemo(
    () =>
      computeDailyHistory(reminders, medicineMap, {
        localDate: activeDailyDate,
        nowMs,
        missedWindowMinutes: preferences.missedWindowMinutes,
      }),
    [reminders, medicineMap, activeDailyDate, nowMs, preferences.missedWindowMinutes]
  );

  const weeklyReport = useMemo(
    () =>
      computeWeeklyHistory(reminders, medicineMap, {
        endDateIso: activeWeekEnd,
        nowMs,
        missedWindowMinutes: preferences.missedWindowMinutes,
      }),
    [reminders, medicineMap, activeWeekEnd, nowMs, preferences.missedWindowMinutes]
  );

  const monthlyReport = useMemo(
    () =>
      computeMonthlyHistory(reminders, medicineMap, {
        year: monthCursor.year,
        month: monthCursor.month,
        nowMs,
        missedWindowMinutes: preferences.missedWindowMinutes,
      }),
    [reminders, medicineMap, monthCursor, nowMs, preferences.missedWindowMinutes]
  );

  const shiftMonth = (delta) => {
    setMonthCursor((prev) => {
      let nextM = prev.month + delta;
      let nextY = prev.year;
      if (nextM < 1) {
        nextM = 12;
        nextY -= 1;
      } else if (nextM > 12) {
        nextM = 1;
        nextY += 1;
      }
      return { year: nextY, month: nextM };
    });
  };

  const monthLabel = new Date(
    Date.UTC(monthCursor.year, monthCursor.month - 1, 1)
  ).toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });

  const handleExportCsv = () => {
    setExportError('');
    setExportNotice('');
    try {
      const csv = buildAuthorizedReportCsv({
        subjectName,
        dateRangeLabel: `${resolvedRange.startDate} to ${resolvedRange.endDate}`,
        analytics,
        projectedInventory: canViewRefills ? projectedInventory : [],
        permissions: {
          canExport,
          canViewAdherence: canViewAdherence || canViewHistory,
          canViewRefills,
        },
      });
      const safeName = subjectName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      downloadCsvReport(csv, `medi-alarm-report-${safeName}-${resolvedRange.startDate}.csv`);
      setExportNotice('Exported authorized CSV report.');
    } catch (err) {
      setExportError(err.message || 'Unable to export CSV report.');
    }
  };

  const handleExportPdf = () => {
    setExportError('');
    setExportNotice('');
    try {
      openPrintablePdfReport({
        subjectName,
        dateRangeLabel: `${resolvedRange.startDate} to ${resolvedRange.endDate}`,
        analytics,
        projectedInventory: canViewRefills ? projectedInventory : [],
        permissions: {
          canExport,
          canViewAdherence: canViewAdherence || canViewHistory,
          canViewRefills,
        },
      });
    } catch (err) {
      setExportError(err.message || 'Unable to open printable PDF report.');
    }
  };

  const monthlyDailySeries = useMemo(
    () =>
      monthlyReport.calendarCells
        .filter((c) => !c.isPadding)
        .map((c) => ({
          localDate: c.localDate,
          weekday: c.weekday,
          ...c.stats,
        })),
    [monthlyReport.calendarCells]
  );

  return (
    <div className="container">
      <div className="home-greeting" style={{ marginBottom: '0.85rem' }}>
        <div className="flex-row" style={{ gap: '0.5rem' }}>
          <h1>{t('reports.title')}</h1>
        </div>

        <div className="flex-row" style={{ gap: '0.45rem' }}>
          {canExport && activeTab !== 'connected' ? (
            <>
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleExportCsv}>
                <Download size={15} />
                <span>{t('reports.exportCsv')}</span>
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleExportPdf}>
                <Printer size={15} />
                <span>{t('reports.printPdf')}</span>
              </button>
            </>
          ) : (
            !isOwnWorkspace &&
            activeTab !== 'connected' && (
              <span className="badge badge-neutral" title="Owner must grant Export Reports permission">
                <Lock size={12} style={{ marginRight: '0.25rem' }} /> Export Restricted
              </span>
            )
          )}
          <Link to="/medical-reports" className="btn btn-secondary btn-sm">
            <FileText size={15} />
            <span>{t('nav.medicalReports')}</span>
          </Link>
          <Link to="/refills" className="btn btn-primary btn-sm">
            <Package size={15} />
            <span>{t('nav.refills')}</span>
          </Link>
        </div>
      </div>

      {/* Show Profile Switcher whenever connected family members have viewing permission */}
      {activeTab !== 'connected' && accessibleFamily.length > 0 && (
        <div className="workspace-switcher" style={{ marginBottom: '0.85rem', padding: '0.6rem 0.85rem' }} role="group" aria-label="Choose report profile">
          <span className="text-sm text-muted" style={{ fontWeight: 600 }}>
            Profile:
          </span>
          <button
            type="button"
            className={`tag-pill-btn ${isOwnWorkspace ? 'active' : ''}`}
            onClick={() => setSelectedOwnerId('self')}
          >
            <User size={14} />
            <span>Myself</span>
          </button>

          {accessibleFamily.map((member) => (
            <button
              key={member.uid}
              type="button"
              className={`tag-pill-btn ${selectedOwnerId === member.uid ? 'active' : ''}`}
              onClick={() => setSelectedOwnerId(member.uid)}
            >
              <Users size={14} />
              <span>{member.name || 'Family Member'}</span>
            </button>
          ))}
        </div>
      )}

      {(error || exportError) && (
        <div className="mb-2">
          <AlertBanner type="danger">{error || exportError}</AlertBanner>
        </div>
      )}
      {exportNotice && (
        <div className="mb-2">
          <AlertBanner type="success">{exportNotice}</AlertBanner>
        </div>
      )}

      {/* Clean Compact Navigation Tabs */}
      <div style={{ marginBottom: '1rem' }}>
        <div className="reminder-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'overview'}
            className={`reminder-tab-btn ${activeTab === 'overview' ? 'active' : ''}`}
            onClick={() => setActiveTab('overview')}
          >
            <BarChart3 size={15} />
            <span>Overview</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'daily'}
            className={`reminder-tab-btn ${activeTab === 'daily' ? 'active' : ''}`}
            onClick={() => setActiveTab('daily')}
          >
            <FileText size={15} />
            <span>Daily</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'weekly'}
            className={`reminder-tab-btn ${activeTab === 'weekly' ? 'active' : ''}`}
            onClick={() => setActiveTab('weekly')}
          >
            <Activity size={15} />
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
            aria-selected={activeTab === 'connected'}
            className={`reminder-tab-btn ${activeTab === 'connected' ? 'active' : ''}`}
            onClick={() => setActiveTab('connected')}
          >
            <Users size={15} />
            <span>Family ({accessibleFamily.length})</span>
          </button>
        </div>
      </div>

      {/* TAB 5: CONNECTED USERS OVERVIEW (Family Monitoring & Pharmacist-Tagged Overview) */}
      {activeTab === 'connected' && (
        <ConnectedCareOverview
          activeIncoming={activeIncoming}
          activeOutgoing={activeOutgoing}
          currentUid={firebaseUser?.uid || ''}
        />
      )}

      {/* Access guard for personal/connected tabs */}
      {activeTab !== 'connected' && !canViewAdherence && !canViewHistory && (
        <div className="card">
          <AlertBanner type="warning">
            You do not have Adherence Statistics or Reminder History permission for this profile.
          </AlertBanner>
        </div>
      )}

      {/* TAB 1: ANALYTICS OVERVIEW — GRAPHICAL PRESENTATION ON TOP */}
      {activeTab === 'overview' && (canViewAdherence || canViewHistory) && (
        <div className="form-stack">
          {/* Compact Period Filter directly above charts */}
          <div className="card" style={{ padding: '0.85rem 1.05rem' }}>
            <DateRangeFilter
              preset={rangePreset}
              customStart={customStart}
              customEnd={customEnd}
              resolvedRange={resolvedRange}
              onPresetChange={setRangePreset}
              onCustomChange={({ start, end }) => {
                setCustomStart(start);
                setCustomEnd(end);
              }}
            />
          </div>

          {/* 1. PRIMARY CHARTS FIRST (Visible immediately at top on PC & Mobile) */}
          {loading ? (
            <div className="card text-muted text-sm">Loading visual charts...</div>
          ) : (
            <>
              <div className="dashboard-grid">
                <div className="card">
                  <div className="card-top">
                    <div>
                      <h2 className="card-title">Taken vs. Skipped vs. Missed</h2>
                      <p className="card-subtitle">
                        Dose distribution ({resolvedRange.startDate} to {resolvedRange.endDate})
                      </p>
                    </div>
                  </div>
                  <TakenSkippedMissedDoughnut
                    taken={analytics.doughnut.taken}
                    skipped={analytics.doughnut.skipped}
                    missed={analytics.doughnut.missed}
                    completionPercent={analytics.summary.completionPercent}
                  />
                </div>

                <div className="card">
                  <div className="card-top">
                    <div>
                      <h2 className="card-title">Adherence Trend (%)</h2>
                      <p className="card-subtitle">
                        Daily completion percentage across eligible days
                      </p>
                    </div>
                  </div>
                  <AdherenceTrendLineChart dailySeries={analytics.dailySeries} />
                </div>
              </div>

              <div className="dashboard-grid">
                <div className="card">
                  <div className="card-top">
                    <div>
                      <h2 className="card-title">Daily Medicine Activity</h2>
                      <p className="card-subtitle">Tap any bar to open that day&apos;s report</p>
                    </div>
                  </div>
                  <DailyActivityBarChart
                    dailySeries={analytics.dailySeries}
                    onSelectDate={(d) => {
                      setDailyDate(d);
                      setActiveTab('daily');
                    }}
                  />
                </div>

                <div className="card">
                  <div className="card-top">
                    <div>
                      <h2 className="card-title">Refill Status Overview</h2>
                      <p className="card-subtitle">Current stock status across tracked medicines</p>
                    </div>
                  </div>
                  {canViewRefills ? (
                    <RefillStatusChart refillCounts={analytics.refillCounts} />
                  ) : (
                    <div className="chart-empty">
                      Refill inventory access is not granted for this connected profile.
                    </div>
                  )}
                </div>
              </div>

              <div className="card">
                <div className="card-top">
                  <div>
                    <h2 className="card-title">Medicine-Wise Comparison</h2>
                    <p className="card-subtitle">Completion rate per medicine</p>
                  </div>
                </div>
                <MedicineComparisonChart medicineBreakdown={analytics.medicineBreakdown} />
              </div>
            </>
          )}

          {/* 2. SUMMARY STATS BELOW CHARTS */}
          <div className="stats-grid">
            <div className="stat-card">
              <div>
                <div className="stat-label">Period Adherence %</div>
                <div className="stat-value">
                  {analytics.summary.completionPercent === null
                    ? '—'
                    : `${analytics.summary.completionPercent}%`}
                </div>
              </div>
              <BarChart3 size={22} color="var(--primary)" />
            </div>
            <div className="stat-card">
              <div>
                <div className="stat-label">Scheduled / Eligible</div>
                <div className="stat-value">
                  {analytics.summary.totalScheduled} / {analytics.summary.eligibleCount}
                </div>
              </div>
            </div>
            <div className="stat-card">
              <div>
                <div className="stat-label">Taken</div>
                <div className="stat-value" style={{ color: '#15803d' }}>
                  {analytics.summary.taken}
                </div>
              </div>
            </div>
            <div className="stat-card">
              <div>
                <div className="stat-label">Skipped / Missed</div>
                <div className="stat-value">
                  <span style={{ color: '#b45309' }}>{analytics.summary.skipped}</span>
                  {' / '}
                  <span style={{ color: '#b91c1c' }}>{analytics.summary.missed}</span>
                </div>
              </div>
            </div>
            <div className="stat-card">
              <div>
                <div className="stat-label">Overall Adherence</div>
                <div className="stat-value">
                  {analytics.overall.completionPercent === null
                    ? '—'
                    : `${analytics.overall.completionPercent}%`}
                </div>
              </div>
            </div>
            <div className="stat-card">
              <div>
                <div className="stat-label">Active Medicines</div>
                <div className="stat-value">{analytics.medicineCounts.active}</div>
              </div>
              <Pill size={22} color="var(--accent-teal)" />
            </div>
            <div className="stat-card">
              <div>
                <div className="stat-label">Completed Medicines</div>
                <div className="stat-value">{analytics.medicineCounts.completed}</div>
              </div>
            </div>
            <div className="stat-card">
              <div>
                <div className="stat-label">Refills Needed</div>
                <div className="stat-value" style={{ color: '#b91c1c' }}>
                  {canViewRefills ? analytics.refillCounts.needingRefill : '—'}
                </div>
              </div>
              <Package size={22} color="#d97706" />
            </div>
          </div>

          <p className="text-muted text-sm" style={{ margin: '0.25rem 0 0', textAlign: 'center' }}>
            Tracking metrics only (Taken ÷ Eligible Scheduled × 100) — not a medical diagnosis.
          </p>
        </div>
      )}

      {/* TAB 2: DAILY REPORT — CHART FIRST */}
      {activeTab === 'daily' && (canViewAdherence || canViewHistory) && (
        <div className="form-stack">
          <div className="card" style={{ padding: '0.85rem 1.05rem' }}>
            <div className="flex-between" style={{ flexWrap: 'wrap', gap: '0.75rem' }}>
              <div className="flex-row">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setDailyDate(addDaysToIsoDate(activeDailyDate, -1))}
                >
                  <ChevronLeft size={15} />
                  <span>Prev</span>
                </button>
                <input
                  type="date"
                  className="input"
                  style={{ width: 'auto' }}
                  value={activeDailyDate}
                  onChange={(e) => setDailyDate(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setDailyDate(addDaysToIsoDate(activeDailyDate, 1))}
                >
                  <span>Next</span>
                  <ChevronRight size={15} />
                </button>
              </div>
              <strong>
                Daily Completion:{' '}
                {dailyReport.stats.completionPercent === null
                  ? '—'
                  : `${dailyReport.stats.completionPercent}%`}
              </strong>
            </div>
          </div>

          {/* Visual Chart First on Daily Tab */}
          <div className="card">
            <h2 className="card-title mb-1">Daily Breakdown ({activeDailyDate})</h2>
            <TakenSkippedMissedDoughnut
              taken={dailyReport.stats.taken}
              skipped={dailyReport.stats.skipped}
              missed={dailyReport.stats.missed}
              completionPercent={dailyReport.stats.completionPercent}
            />
          </div>

          <div className="stats-grid">
            <div className="stat-card">
              <div>
                <div className="stat-label">Scheduled</div>
                <div className="stat-value">{dailyReport.stats.totalScheduled}</div>
              </div>
            </div>
            <div className="stat-card">
              <div>
                <div className="stat-label">Taken</div>
                <div className="stat-value" style={{ color: '#15803d' }}>
                  {dailyReport.stats.taken}
                </div>
              </div>
            </div>
            <div className="stat-card">
              <div>
                <div className="stat-label">Skipped</div>
                <div className="stat-value" style={{ color: '#b45309' }}>
                  {dailyReport.stats.skipped}
                </div>
              </div>
            </div>
            <div className="stat-card">
              <div>
                <div className="stat-label">Missed</div>
                <div className="stat-value" style={{ color: '#b91c1c' }}>
                  {dailyReport.stats.missed}
                </div>
              </div>
            </div>
          </div>

          <div className="card">
            <h2 className="card-title mb-1">Medicine-Wise Activity ({activeDailyDate})</h2>
            {dailyReport.rows.length === 0 ? (
              <div className="empty-state text-muted text-sm">
                No reminders recorded for {activeDailyDate}.
              </div>
            ) : (
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Medicine</th>
                      <th>Dosage</th>
                      <th>Scheduled</th>
                      <th>Confirmed</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dailyReport.rows.map((row) => (
                      <tr key={row.docId || row.reminderId}>
                        <td>
                          <strong>{row.medicineName}</strong>{' '}
                          <span className="text-muted text-sm">{row.medicineStrength}</span>
                        </td>
                        <td>{row.dosageInstructions || '—'}</td>
                        <td>{formatTime12Hour(row.scheduledTime)}</td>
                        <td>
                          {row.confirmationTimeMs
                            ? formatReminderClockTime(row.confirmationTimeMs, row.timezone)
                            : '—'}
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
        </div>
      )}

      {/* TAB 3: WEEKLY REPORT */}
      {activeTab === 'weekly' && (canViewAdherence || canViewHistory) && (
        <div className="form-stack">
          <div className="card">
            <div className="flex-between" style={{ flexWrap: 'wrap', gap: '0.75rem' }}>
              <div className="flex-row">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setWeekEndDate(addDaysToIsoDate(activeWeekEnd, -7))}
                >
                  <ChevronLeft size={15} />
                  <span>Previous Week</span>
                </button>
                <strong>
                  {weeklyReport.startDateIso} → {weeklyReport.endDateIso}
                </strong>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setWeekEndDate(addDaysToIsoDate(activeWeekEnd, 7))}
                >
                  <span>Next Week</span>
                  <ChevronRight size={15} />
                </button>
              </div>
              <strong>
                Weekly Completion:{' '}
                {weeklyReport.stats.completionPercent === null
                  ? '—'
                  : `${weeklyReport.stats.completionPercent}%`}
              </strong>
            </div>
          </div>

          <div className="dashboard-grid">
            <div className="card">
              <h2 className="card-title mb-1">7-Day Taken / Skipped / Missed Activity</h2>
              <DailyActivityBarChart
                dailySeries={weeklyReport.days.map((d) => ({
                  localDate: d.localDate,
                  weekday: d.weekday,
                  ...d.stats,
                }))}
                onSelectDate={(d) => {
                  setDailyDate(d);
                  setActiveTab('daily');
                }}
              />
            </div>

            <div className="card">
              <h2 className="card-title mb-1">Weekly Adherence Line Chart</h2>
              <AdherenceTrendLineChart
                dailySeries={weeklyReport.days.map((d) => ({
                  localDate: d.localDate,
                  weekday: d.weekday,
                  ...d.stats,
                }))}
              />
            </div>
          </div>

          <div className="card">
            <h2 className="card-title mb-1">Medicine-Specific Weekly Breakdown</h2>
            <MedicineComparisonChart medicineBreakdown={weeklyReport.medicineBreakdown} />
          </div>
        </div>
      )}

      {/* TAB 4: MONTHLY REPORT — GRAPHS FIRST */}
      {activeTab === 'monthly' && (canViewAdherence || canViewHistory) && (
        <div className="form-stack">
          <div className="card" style={{ padding: '0.85rem 1.05rem' }}>
            <div className="flex-between" style={{ flexWrap: 'wrap', gap: '0.75rem' }}>
              <div className="flex-row">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => shiftMonth(-1)}
                >
                  <ChevronLeft size={15} />
                  <span>Prev</span>
                </button>
                <strong>{monthLabel}</strong>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => shiftMonth(1)}
                >
                  <span>Next</span>
                  <ChevronRight size={15} />
                </button>
              </div>
              <strong>
                Monthly Completion:{' '}
                {monthlyReport.stats.completionPercent === null
                  ? '—'
                  : `${monthlyReport.stats.completionPercent}%`}
              </strong>
            </div>
          </div>

          {/* Visual Monthly Charts on Top */}
          <div className="dashboard-grid">
            <div className="card">
              <h2 className="card-title mb-1">Monthly Completion Trend</h2>
              <AdherenceTrendLineChart dailySeries={monthlyDailySeries} />
            </div>

            <div className="card">
              <h2 className="card-title mb-1">Taken vs. Skipped vs. Missed</h2>
              <TakenSkippedMissedDoughnut
                taken={monthlyReport.stats.taken}
                skipped={monthlyReport.stats.skipped}
                missed={monthlyReport.stats.missed}
                completionPercent={monthlyReport.stats.completionPercent}
              />
            </div>
          </div>

          <div className="card">
            <h2 className="card-title mb-1">Monthly Calendar Overview ({monthLabel})</h2>
            <p className="card-subtitle mb-1">Tap any day to open its Daily Report.</p>
            <div className="calendar-grid-7">
              {WEEKDAY_HEADERS.map((wd) => (
                <div key={wd} className="calendar-weekday-head">
                  {wd}
                </div>
              ))}
              {monthlyReport.calendarCells.map((cell) =>
                cell.isPadding ? (
                  <div key={cell.key} className="calendar-cell padding" />
                ) : (
                  <button
                    key={cell.key}
                    type="button"
                    className={`calendar-cell level-${cell.indicator}`}
                    onClick={() => {
                      setDailyDate(cell.localDate);
                      setActiveTab('daily');
                    }}
                  >
                    <strong>{cell.dayNumber}</strong>
                    {cell.stats.eligibleCount > 0 ? (
                      <div style={{ fontSize: '0.73rem' }}>
                        <strong>{cell.stats.completionPercent}%</strong>
                        <div className="text-muted">
                          {cell.stats.taken}/{cell.stats.eligibleCount}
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
            <h2 className="card-title mb-1">Medicine-Specific Monthly Stats</h2>
            <MedicineComparisonChart medicineBreakdown={monthlyReport.medicineBreakdown} />
          </div>

          <div className="stats-grid">
            <div className="stat-card">
              <div>
                <div className="stat-label">Scheduled</div>
                <div className="stat-value">{monthlyReport.stats.totalScheduled}</div>
              </div>
            </div>
            <div className="stat-card">
              <div>
                <div className="stat-label">Taken</div>
                <div className="stat-value" style={{ color: '#15803d' }}>
                  {monthlyReport.stats.taken}
                </div>
              </div>
            </div>
            <div className="stat-card">
              <div>
                <div className="stat-label">Skipped</div>
                <div className="stat-value" style={{ color: '#b45309' }}>
                  {monthlyReport.stats.skipped}
                </div>
              </div>
            </div>
            <div className="stat-card">
              <div>
                <div className="stat-label">Missed</div>
                <div className="stat-value" style={{ color: '#b91c1c' }}>
                  {monthlyReport.stats.missed}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
