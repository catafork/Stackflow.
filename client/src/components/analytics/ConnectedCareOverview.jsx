import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ExternalLink,
  Lock,
  Package,
  Search,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { db } from '../../firebase/firebaseConfig';
import { useDebouncedValue } from '../../hooks/useDebounce';
import { AlertBanner } from '../common/AlertBanner';
import { computeCompletionStats, computeWeeklyHistory } from '../../utils/adherenceEngine';
import { buildMutualFamilyMembers } from '../../utils/familyConnections';
import { computeInventoryProjection, REFILL_STATUS_META } from '../../utils/refillEngine';
import { getTodayIsoInTimezone, toMillisSafe } from '../../utils/reminderEngine';
import { dedupeCachedRequest } from '../../utils/requestCache';
import { getProfileTagLabel, sanitizePermissions } from '../../utils/validation';

function getInitials(name = 'U') {
  return String(name)
    .split(' ')
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

/**
 * Unified Connected Users Care Overview (Family Monitoring & Pharmacist-Tagged Overview).
 * Strictly enforces user-controlled permissions: displays ONLY connected users who
 * explicitly granted monitoring permissions (NEVER automatic based on profile tags).
 */
export function ConnectedCareOverview({
  activeIncoming = [],
  activeOutgoing = [],
  currentUid = '',
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearch = useDebouncedValue(searchQuery, 300);
  const [filterMode, setFilterMode] = useState('all'); // all | low_adherence | refill_alerts
  const [summaries, setSummaries] = useState({});
  const [loading, setLoading] = useState(false);
  const [focusedOwnerId, setFocusedOwnerId] = useState(null);

  const authorizedConnections = useMemo(
    () =>
      buildMutualFamilyMembers({ activeIncoming, activeOutgoing, currentUid })
        .filter((m) => m.canViewReports || m.canViewMedicines || m.canViewReminders || m.canViewRefills)
        .map((m) => ({
          ownerId: m.uid,
          ownerName: m.name,
          ownerPhoto: m.photo,
          ownerTag: m.tag,
          relationship: m.relationship,
          permissions: m.permissions,
          hasOutgoingWorkspace: Boolean(m.outgoingConn),
        })),
    [activeIncoming, activeOutgoing, currentUid]
  );

  const connKey = useMemo(
    () =>
      authorizedConnections
        .map((c) => `${c.ownerId || c.patientId}:${JSON.stringify(c.permissions || {})}`)
        .join('|'),
    [authorizedConnections]
  );

  useEffect(() => {
    if (authorizedConnections.length === 0) {
      setSummaries({});
      setFocusedOwnerId(null);
      setLoading(false);
      return undefined;
    }

    let mounted = true;
    setLoading(true);
    const todayIso = getTodayIsoInTimezone(
      Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
    );

    Promise.all(
      authorizedConnections.map(async (conn) => {
        const ownerId = conn.ownerId || conn.patientId;
        const perms = sanitizePermissions(conn.permissions);

        const canReadMeds =
          perms.viewMedicines ||
          perms.viewMedicineSchedules ||
          perms.viewReminderStatuses ||
          perms.viewReminderHistory ||
          perms.viewAdherenceStats ||
          perms.viewRefillInfo;
        const canReadReminders =
          perms.viewReminderStatuses ||
          perms.viewReminderHistory ||
          perms.viewAdherenceStats ||
          perms.viewMedicines;
        const canReadRefills = perms.viewRefillInfo || perms.manageRefills;

        const cacheKey = `connected-care:${ownerId}:${canReadMeds ? 1 : 0}${canReadReminders ? 1 : 0}${canReadRefills ? 1 : 0}:${todayIso}`;
        const summaryData = await dedupeCachedRequest(
          cacheKey,
          async () => {
            const [medsSnap, schSnap, remSnap, invSnap] = await Promise.all([
              canReadMeds
                ? getDocs(query(collection(db, 'medicines'), where('patientId', '==', ownerId), limit(100))).catch(() => null)
                : Promise.resolve(null),
              canReadMeds
                ? getDocs(query(collection(db, 'medicineSchedules'), where('patientId', '==', ownerId), limit(100))).catch(() => null)
                : Promise.resolve(null),
              canReadReminders
                ? getDocs(query(collection(db, 'medicineReminders'), where('userId', '==', ownerId), limit(250))).catch(() => null)
                : Promise.resolve(null),
              canReadRefills
                ? getDocs(query(collection(db, 'medicineInventory'), where('userId', '==', ownerId), limit(100))).catch(() => null)
                : Promise.resolve(null),
            ]);

            const medicines = medsSnap ? medsSnap.docs.map((d) => ({ docId: d.id, ...d.data() })) : [];
            const schedules = schSnap ? schSnap.docs.map((d) => ({ docId: d.id, ...d.data() })) : [];
            const reminders = remSnap ? remSnap.docs.map((d) => ({ docId: d.id, ...d.data() })) : [];
            const inventories = invSnap ? invSnap.docs.map((d) => ({ id: d.id, ...d.data() })) : [];

            const medMap = {};
            for (const m of medicines) medMap[m.docId || m.medicineId] = m;

            const todayReminders = reminders.filter((r) => r.localDate === todayIso);
            const todayStats = computeCompletionStats(todayReminders);
            const overallStats = computeCompletionStats(reminders);
            const weekly = computeWeeklyHistory(reminders, medMap, { endDateIso: todayIso });

            const projectedInv = inventories.map((inv) => {
              const med = medMap[inv.medicineId || inv.id] || null;
              return {
                ...inv,
                ...computeInventoryProjection({ inventory: inv, medicine: med, schedules, todayIso }),
                medicineName: med?.medicineName || inv.medicineName || 'Medicine',
              };
            });

            const refillAlerts = projectedInv.filter((i) =>
              ['out_of_stock', 'refill_required', 'refill_soon'].includes(i.refillStatus)
            );

            const latestActivity = [...reminders]
              .filter((r) => r.status === 'taken' || r.status === 'skipped' || r.status === 'missed')
              .sort(
                (a, b) =>
                  Math.max(toMillisSafe(b.takenAt), toMillisSafe(b.skippedAt), toMillisSafe(b.scheduledAt)) -
                  Math.max(toMillisSafe(a.takenAt), toMillisSafe(a.skippedAt), toMillisSafe(a.scheduledAt))
              )[0] || null;

            return {
              ownerId,
              activeMedicinesCount: medicines.filter((m) => m.status === 'active').length,
              todayStats,
              overallStats,
              weeklyStats: weekly.stats,
              upcomingToday: todayReminders.filter((r) => r.status === 'upcoming' || r.status === 'due'),
              projectedInv,
              refillAlerts,
              latestActivity,
              medMap,
            };
          },
          { ttlMs: 45000 }
        );

        return [
          ownerId,
          {
            ...summaryData,
            conn,
            perms,
          },
        ];
      })
    ).then((entries) => {
      if (!mounted) return;
      const map = {};
      for (const [id, data] of entries) map[id] = data;
      setSummaries(map);
      setLoading(false);
    });

    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connKey]);

  const rows = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return authorizedConnections
      .map((conn) => {
        const ownerId = conn.ownerId || conn.patientId;
        return {
          ownerId,
          conn,
          data: summaries[ownerId] || null,
        };
      })
      .filter(({ conn, data }) => {
        const name = (conn.ownerName || '').toLowerCase();
        if (q && !name.includes(q)) return false;
        if (filterMode === 'low_adherence') {
          const pct = data?.overallStats?.completionPercent;
          return pct !== null && pct !== undefined && pct < 80;
        }
        if (filterMode === 'refill_alerts') {
          return (data?.refillAlerts?.length || 0) > 0;
        }
        return true;
      });
  }, [authorizedConnections, summaries, debouncedSearch, filterMode]);

  const focused = focusedOwnerId ? summaries[focusedOwnerId] || null : null;

  return (
    <div className="form-stack">
      <AlertBanner type="info">
        <span className="flex-row" style={{ gap: '0.45rem' }}>
          <ShieldCheck size={16} />
          <span>
            Only connected users who explicitly granted you analytics, reminder, or refill
            permissions appear here. Profile tags (Patient / Family Member / Pharmacist) never
            grant automatic access.
          </span>
        </span>
      </AlertBanner>

      <div className="card">
        <div className="card-top">
          <div>
            <h2 className="card-title">
              Authorized Connected Users Overview ({authorizedConnections.length})
            </h2>
            <p className="card-subtitle">
              Monitor medicine adherence, upcoming refill needs, and recent care activity across
              everyone who granted you access.
            </p>
          </div>
          <Users size={22} color="#0f766e" />
        </div>

        <div className="filter-toolbar mb-2">
          <div className="search-input-wrap">
            <Search size={15} className="search-icon" />
            <input
              type="search"
              className="input"
              placeholder="Search connected users..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <div className="flex-row" style={{ flexWrap: 'wrap', gap: '0.4rem' }}>
            {[
              { value: 'all', label: 'All Authorized' },
              { value: 'low_adherence', label: 'Adherence < 80%' },
              { value: 'refill_alerts', label: 'Refill Alerts' },
            ].map((f) => (
              <button
                key={f.value}
                type="button"
                className={`tag-pill-btn ${filterMode === f.value ? 'active' : ''}`}
                style={{ fontSize: '0.8rem', padding: '0.3rem 0.65rem' }}
                onClick={() => setFilterMode(f.value)}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="text-muted text-sm">Loading authorized connected summaries...</div>
        ) : rows.length === 0 ? (
          <div className="empty-state">
            <h3 style={{ margin: '0 0 0.3rem' }}>No authorized connected users to display</h3>
            <p className="text-muted text-sm" style={{ margin: '0 0 0.85rem' }}>
              Connect with another user using an invite code and ask them to enable Adherence
              Statistics, Reminder Statuses, or Refill Info permissions.
            </p>
            <Link to="/connections" className="btn btn-primary btn-sm">
              Manage Connections
            </Link>
          </div>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Connected User</th>
                  <th>Active Meds</th>
                  <th>Taken / Skipped / Missed</th>
                  <th>Adherence %</th>
                  <th>Refill Alerts</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ ownerId, conn, data }) => {
                  const perms = sanitizePermissions(conn.permissions);
                  const canAdh = perms.viewAdherenceStats || perms.viewReminderHistory;
                  const canRefill = perms.viewRefillInfo || perms.manageRefills;
                  return (
                    <tr key={ownerId}>
                      <td>
                        <div className="patient-cell">
                          {conn.ownerPhoto ? (
                            <img src={conn.ownerPhoto} alt={conn.ownerName} className="avatar avatar-xs" />
                          ) : (
                            <span className="avatar avatar-xs">{getInitials(conn.ownerName)}</span>
                          )}
                          <div>
                            <strong>{conn.ownerName || 'Connected User'}</strong>
                            <div className="text-muted" style={{ fontSize: '0.75rem' }}>
                              {getProfileTagLabel(conn.ownerTag)}
                              {conn.relationship ? ` · ${conn.relationship}` : ''}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td>{data?.activeMedicinesCount ?? '—'}</td>
                      <td>
                        {canAdh && data ? (
                          <span>
                            {data.overallStats.taken}T · {data.overallStats.skipped}S ·{' '}
                            {data.overallStats.missed}M
                          </span>
                        ) : (
                          <span className="text-muted">Restricted</span>
                        )}
                      </td>
                      <td>
                        {perms.viewAdherenceStats && data ? (
                          <strong>
                            {data.overallStats.completionPercent === null
                              ? '—'
                              : `${data.overallStats.completionPercent}%`}
                          </strong>
                        ) : (
                          <span className="text-muted">Hidden</span>
                        )}
                      </td>
                      <td>
                        {canRefill && data ? (
                          data.refillAlerts.length > 0 ? (
                            <span className="badge badge-danger">
                              {data.refillAlerts.length} Alert{data.refillAlerts.length > 1 ? 's' : ''}
                            </span>
                          ) : (
                            <span className="badge badge-success">OK</span>
                          )
                        ) : (
                          <span className="text-muted">Hidden</span>
                        )}
                      </td>
                      <td>
                        <div className="table-actions">
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => setFocusedOwnerId(ownerId)}
                          >
                            Monitor
                          </button>
                          <Link
                            to={`/reports?ownerId=${ownerId}&tab=overview`}
                            className="btn btn-ghost btn-sm"
                            title="View Full Report"
                          >
                            Report
                          </Link>
                          <Link
                            to={`/medicines?ownerId=${ownerId}`}
                            className="btn btn-ghost btn-sm"
                            title="View Medicines"
                          >
                            Meds
                          </Link>
                          {conn.hasOutgoingWorkspace && (
                            <Link to={`/connected/${ownerId}`} className="btn btn-ghost btn-sm" title="Open Workspace">
                              <ExternalLink size={14} />
                            </Link>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Focused Family / Care Monitoring Panel */}
      {focused && (
        <div className="card">
          <div className="card-top">
            <div>
              <h2 className="card-title">
                Live Care Monitoring — {focused.conn.ownerName}
              </h2>
              <p className="card-subtitle">
                Displaying strictly the sections authorized by {focused.conn.ownerName}.
              </p>
            </div>
            <div className="flex-row" style={{ flexWrap: 'wrap', gap: '0.45rem' }}>
              <Link
                to={`/medicines?ownerId=${focused.ownerId}`}
                className="btn btn-secondary btn-sm"
              >
                <span>View Medicines</span>
              </Link>
              <Link
                to={`/reports?ownerId=${focused.ownerId}&tab=overview`}
                className="btn btn-secondary btn-sm"
              >
                <span>Full Report</span>
              </Link>
              {focused.perms.viewRefillInfo && (
                <Link to={`/refills?ownerId=${focused.ownerId}`} className="btn btn-secondary btn-sm">
                  <Package size={14} />
                  <span>Refills</span>
                </Link>
              )}
              {focused.conn.hasOutgoingWorkspace && (
                <Link to={`/connected/${focused.ownerId}`} className="btn btn-primary btn-sm">
                  Open Workspace
                </Link>
              )}
            </div>
          </div>

          <div className="stats-grid mb-2">
            <div className="stat-card">
              <div>
                <div className="stat-label">Today Taken / Total</div>
                <div className="stat-value">
                  {focused.perms.viewReminderStatuses || focused.perms.viewReminderHistory
                    ? `${focused.todayStats.taken} / ${focused.todayStats.totalScheduled}`
                    : 'Locked'}
                </div>
              </div>
              <Activity size={20} color="#0f766e" />
            </div>
            <div className="stat-card">
              <div>
                <div className="stat-label">7-Day Adherence</div>
                <div className="stat-value">
                  {focused.perms.viewAdherenceStats
                    ? focused.weeklyStats.completionPercent === null
                      ? '—'
                      : `${focused.weeklyStats.completionPercent}%`
                    : 'Locked'}
                </div>
              </div>
            </div>
            <div className="stat-card">
              <div>
                <div className="stat-label">Upcoming Today</div>
                <div className="stat-value">
                  {focused.perms.viewReminderStatuses ? focused.upcomingToday.length : 'Locked'}
                </div>
              </div>
            </div>
            <div className="stat-card">
              <div>
                <div className="stat-label">Refill Alerts</div>
                <div className="stat-value">
                  {focused.perms.viewRefillInfo ? focused.refillAlerts.length : 'Locked'}
                </div>
              </div>
              <AlertTriangle size={20} color="#d97706" />
            </div>
          </div>

          {focused.perms.viewRefillInfo ? (
            focused.refillAlerts.length > 0 ? (
              <div className="form-stack">
                <strong>Active Refill Alerts:</strong>
                {focused.refillAlerts.map((item) => {
                  const meta = REFILL_STATUS_META[item.refillStatus] || REFILL_STATUS_META.refill_soon;
                  return (
                    <div key={item.medicineId} className="section-subcard flex-between">
                      <div>
                        <strong>{item.medicineName}</strong> · {item.availableQuantity} {item.unit}{' '}
                        {item.estimatedRunOutDate ? `(Est. run-out: ${item.estimatedRunOutDate})` : ''}
                      </div>
                      <span className={`badge ${meta.badgeClass}`}>{meta.label}</span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="text-muted text-sm">No refill alerts for this connected user.</div>
            )
          ) : (
            <div className="section-subcard text-muted text-sm flex-row">
              <Lock size={15} />
              <span>Refill monitoring permission is not granted for this user.</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
