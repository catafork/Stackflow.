import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  History,
  Package,
  PackagePlus,
  Pill,
  Plus,
  Search,
  Settings,
  SlidersHorizontal,
  User,
  Users,
} from 'lucide-react';
import { AlertBanner } from '../../components/common/AlertBanner';
import { Modal } from '../../components/common/Modal';
import { InventoryConfigForm } from '../../components/refills/InventoryConfigForm';
import { RefillActionForm } from '../../components/refills/RefillActionModal';
import { usePreferences } from '../../context/PreferencesContext';
import { useAuth } from '../../hooks/useAuth';
import { useConnections } from '../../hooks/useConnections';
import { useDebouncedValue } from '../../hooks/useDebounce';
import { useInventory } from '../../hooks/useInventory';
import {
  adjustMedicineQuantity,
  markMedicineAsRefilled,
  saveMedicineInventory,
} from '../../services/inventoryService';
import { buildMutualFamilyMembers } from '../../utils/familyConnections';
import { formatDateValue } from '../../utils/patientValidation';
import { REFILL_STATUS_META } from '../../utils/refillEngine';
import { sanitizePermissions } from '../../utils/validation';

const STATUS_FILTERS = [
  { value: 'all', label: 'All Tracked' },
  { value: 'out_of_stock', label: 'Out of Stock' },
  { value: 'refill_required', label: 'Refill Required' },
  { value: 'refill_soon', label: 'Refill Soon' },
  { value: 'sufficient', label: 'Sufficient Supply' },
  { value: 'estimate_unavailable', label: 'Estimate Unavailable' },
];

export function RefillsPage() {
  const [searchParams] = useSearchParams();
  const { firebaseUser, userProfile } = useAuth();
  const { t } = usePreferences();
  const { activeIncoming, activeOutgoing } = useConnections();

  const requestedOwner = searchParams.get('ownerId') || '';
  const [selectedOwnerId, setSelectedOwnerId] = useState('self');
  const [activeTab, setActiveTab] = useState('inventory'); // inventory | refill_history | adjustments
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearchQuery = useDebouncedValue(searchQuery, 300);
  const [statusFilter, setStatusFilter] = useState('all');

  const [configModal, setConfigModal] = useState(null); // { medicine, existingInventory }
  const [actionModal, setActionModal] = useState(null); // { mode: 'refill'|'adjust', item, medicine }
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');

  const accessibleConnections = useMemo(
    () =>
      buildMutualFamilyMembers({
        activeIncoming,
        activeOutgoing,
        currentUid: firebaseUser?.uid || '',
      })
        .filter((m) => m.canViewRefills)
        .map((m) => ({
          ownerId: m.uid,
          patientId: m.uid,
          ownerName: m.name,
          permissions: m.permissions,
        })),
    [activeIncoming, activeOutgoing, firebaseUser?.uid]
  );

  useEffect(() => {
    if (!requestedOwner) return;
    const match = accessibleConnections.find(
      (c) => (c.ownerId || c.patientId) === requestedOwner
    );
    if (match) setSelectedOwnerId(requestedOwner);
  }, [requestedOwner, accessibleConnections]);

  const isOwnWorkspace = selectedOwnerId === 'self';
  const activeConn = useMemo(
    () =>
      isOwnWorkspace
        ? null
        : accessibleConnections.find((c) => (c.ownerId || c.patientId) === selectedOwnerId) || null,
    [isOwnWorkspace, accessibleConnections, selectedOwnerId]
  );

  const perms = sanitizePermissions(activeConn?.permissions);
  const canView = isOwnWorkspace || perms.viewRefillInfo || perms.manageRefills;
  const canWrite = isOwnWorkspace || perms.manageRefills;
  const targetUserId = isOwnWorkspace ? firebaseUser?.uid : activeConn ? selectedOwnerId : null;

  const {
    schedules,
    medicineMap,
    projectedInventory,
    untrackedActiveMedicines,
    portfolio,
    refillHistory,
    adjustments,
    todayIso,
    loading,
    error,
  } = useInventory({ targetUserId, canView });

  const filteredInventory = useMemo(() => {
    const q = debouncedSearchQuery.trim().toLowerCase();
    return projectedInventory
      .filter((item) => {
        if (statusFilter !== 'all' && item.refillStatus !== statusFilter) return false;
        if (!q) return true;
        return (
          item.medicineName.toLowerCase().includes(q) ||
          (item.medicineStrength || '').toLowerCase().includes(q) ||
          (item.unit || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const pa = REFILL_STATUS_META[a.refillStatus]?.priority ?? 9;
        const pb = REFILL_STATUS_META[b.refillStatus]?.priority ?? 9;
        if (pa !== pb) return pa - pb;
        return a.medicineName.localeCompare(b.medicineName);
      });
  }, [projectedInventory, debouncedSearchQuery, statusFilter]);

  const handleSaveConfig = async (formValues) => {
    if (!configModal?.medicine) return;
    setSaving(true);
    setActionError('');
    setNotice('');
    try {
      await saveMedicineInventory({
        medicine: configModal.medicine,
        schedules,
        formValues,
        actorUid: firebaseUser.uid,
        existingInventory: configModal.existingInventory,
      });
      setNotice(`Saved inventory settings for ${configModal.medicine.medicineName}.`);
      setConfigModal(null);
    } catch (err) {
      setActionError(err.message || 'Unable to save inventory settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleRefillConfirm = async ({ quantityAdded, refillDate, notes }) => {
    if (!actionModal?.item) return;
    setSaving(true);
    setActionError('');
    setNotice('');
    try {
      const med = actionModal.medicine || {
        docId: actionModal.item.medicineId,
        medicineId: actionModal.item.medicineId,
        patientId: actionModal.item.userId,
        medicineName: actionModal.item.medicineName,
      };
      const res = await markMedicineAsRefilled({
        medicine: med,
        schedules,
        quantityAdded,
        refillDate,
        notes,
        actorUid: firebaseUser.uid,
      });
      setNotice(
        `Marked ${med.medicineName} as refilled (+${quantityAdded} ${actionModal.item.unit}). Updated stock: ${res.newQuantity} ${actionModal.item.unit}.`
      );
      setActionModal(null);
    } catch (err) {
      setActionError(err.message || 'Could not record refill.');
    } finally {
      setSaving(false);
    }
  };

  const handleAdjustConfirm = async ({ adjustmentType, amount, notes }) => {
    if (!actionModal?.item) return;
    setSaving(true);
    setActionError('');
    setNotice('');
    try {
      const med = actionModal.medicine || {
        docId: actionModal.item.medicineId,
        medicineId: actionModal.item.medicineId,
        patientId: actionModal.item.userId,
        medicineName: actionModal.item.medicineName,
      };
      const res = await adjustMedicineQuantity({
        medicine: med,
        schedules,
        adjustmentType,
        amount,
        notes,
        actorUid: firebaseUser.uid,
      });
      setNotice(
        `Adjusted ${med.medicineName} stock to ${res.newQuantity} ${actionModal.item.unit}.`
      );
      setActionModal(null);
    } catch (err) {
      setActionError(err.message || 'Could not adjust quantity.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="container">
      <div className="page-header">
        <div>
          <div className="flex-row" style={{ gap: '0.55rem' }}>
            <Package size={25} color="var(--primary)" />
            <h1 className="page-title">{t('refills.title')}</h1>
          </div>
          <p className="page-subtitle">{t('refills.subtitle')}</p>
        </div>

        <div className="flex-row">
          <Link to="/reports" className="btn btn-secondary btn-sm">
            {t('reports.title')}
          </Link>
          <Link to="/medicines" className="btn btn-primary btn-sm">
            <Pill size={15} />
            <span>{t('nav.medicines')}</span>
          </Link>
        </div>
      </div>

      {/* Connected Workspace Switcher */}
      <div className="workspace-switcher" role="group" aria-label="Choose inventory profile">
        <span className="text-sm text-muted" style={{ fontWeight: 600 }}>
          Viewing:
        </span>
        <button
          type="button"
          className={`tag-pill-btn ${isOwnWorkspace ? 'active' : ''}`}
          onClick={() => setSelectedOwnerId('self')}
        >
          <User size={15} />
          <span>{userProfile?.fullName || 'My Inventory'} (Me)</span>
        </button>

        {accessibleConnections.map((conn) => {
          const ownerId = conn.ownerId || conn.patientId;
          const active = selectedOwnerId === ownerId;
          return (
            <button
              key={ownerId}
              type="button"
              className={`tag-pill-btn ${active ? 'active' : ''}`}
              onClick={() => setSelectedOwnerId(ownerId)}
            >
              <Users size={15} />
              <span>{conn.ownerName || 'Connected User'}</span>
            </button>
          );
        })}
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

      {!isOwnWorkspace && !activeConn && (
        <div className="card mb-2">
          <AlertBanner type="warning">
            Refill access for this user is not currently active or was revoked.
          </AlertBanner>
        </div>
      )}

      {canView && targetUserId && (
        <>
          {/* Summary Stats Cards */}
          <div className="stats-grid mb-2">
            <div className="stat-card">
              <div>
                <div className="stat-label">Total Tracked</div>
                <div className="stat-value">{portfolio.counts.totalTracked}</div>
              </div>
              <Package size={24} color="#0f766e" />
            </div>

            <div className="stat-card">
              <div>
                <div className="stat-label">Refill Required / Out</div>
                <div className="stat-value" style={{ color: '#b91c1c' }}>
                  {portfolio.counts.refillRequired + portfolio.counts.outOfStock}
                </div>
              </div>
              <AlertTriangle size={24} color="#dc2626" />
            </div>

            <div className="stat-card">
              <div>
                <div className="stat-label">Refill Soon</div>
                <div className="stat-value" style={{ color: '#b45309' }}>
                  {portfolio.counts.refillSoon}
                </div>
              </div>
              <CalendarClock size={24} color="#d97706" />
            </div>

            <div className="stat-card">
              <div>
                <div className="stat-label">Sufficient Supply</div>
                <div className="stat-value" style={{ color: '#15803d' }}>
                  {portfolio.counts.sufficient}
                </div>
              </div>
              <CheckCircle2 size={24} color="#15803d" />
            </div>
          </div>

          <div className="mb-2">
            <AlertBanner type="info">
              Supply durations and run-out dates are <strong>estimates</strong> calculated from your
              available quantity and configured schedules — not guaranteed depletion dates. Adjust
              quantities manually anytime if actual usage differs.
            </AlertBanner>
          </div>

          {/* Tabs */}
          <div className="mb-2">
            <div className="reminder-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'inventory'}
                className={`reminder-tab-btn ${activeTab === 'inventory' ? 'active' : ''}`}
                onClick={() => setActiveTab('inventory')}
              >
                <Package size={15} />
                <span>Tracked Inventory ({projectedInventory.length})</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'refill_history'}
                className={`reminder-tab-btn ${activeTab === 'refill_history' ? 'active' : ''}`}
                onClick={() => setActiveTab('refill_history')}
              >
                <PackagePlus size={15} />
                <span>Refill History ({refillHistory.length})</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'adjustments'}
                className={`reminder-tab-btn ${activeTab === 'adjustments' ? 'active' : ''}`}
                onClick={() => setActiveTab('adjustments')}
              >
                <History size={15} />
                <span>Adjustment Log ({adjustments.length})</span>
              </button>
            </div>
          </div>

          {activeTab === 'inventory' && (
            <div className="form-stack">
              {/* Untracked Active Medicines Quick-Setup */}
              {canWrite && untrackedActiveMedicines.length > 0 && (
                <div className="card">
                  <div className="card-top">
                    <div>
                      <h2 className="card-title">
                        Add Inventory Tracking ({untrackedActiveMedicines.length} untracked active
                        medicine{untrackedActiveMedicines.length > 1 ? 's' : ''})
                      </h2>
                      <p className="card-subtitle">
                        Link available quantities and refill thresholds directly to your existing
                        medicines without duplicating medicine records.
                      </p>
                    </div>
                  </div>
                  <div className="flex-row" style={{ flexWrap: 'wrap', gap: '0.5rem' }}>
                    {untrackedActiveMedicines.map((med) => (
                      <button
                        key={med.docId || med.medicineId}
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() =>
                          setConfigModal({ medicine: med, existingInventory: null })
                        }
                      >
                        <Plus size={14} />
                        <span>
                          Track {med.medicineName} ({med.strength})
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Search & Status Filters */}
              <div className="card">
                <div className="filter-toolbar mb-2">
                  <div className="search-input-wrap">
                    <Search size={15} className="search-icon" />
                    <input
                      type="search"
                      className="input"
                      placeholder="Search tracked medicines..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                    />
                  </div>
                  <div className="flex-row" style={{ flexWrap: 'wrap', gap: '0.35rem' }}>
                    {STATUS_FILTERS.map((f) => (
                      <button
                        key={f.value}
                        type="button"
                        className={`tag-pill-btn ${statusFilter === f.value ? 'active' : ''}`}
                        style={{ fontSize: '0.8rem', padding: '0.3rem 0.65rem' }}
                        onClick={() => setStatusFilter(f.value)}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                {loading ? (
                  <div className="text-muted text-sm">Loading medicine inventory...</div>
                ) : filteredInventory.length === 0 ? (
                  <div className="empty-state">
                    <h3 style={{ margin: '0 0 0.35rem' }}>No tracked inventory records</h3>
                    <p className="text-muted text-sm" style={{ margin: 0 }}>
                      {projectedInventory.length === 0
                        ? 'Select an active medicine above to start tracking available supply and refill reminders.'
                        : 'No tracked medicines match your current search or refill status filter.'}
                    </p>
                  </div>
                ) : (
                  <div className="dashboard-grid">
                    {filteredInventory.map((item) => {
                      const meta =
                        REFILL_STATUS_META[item.refillStatus] || REFILL_STATUS_META.sufficient;
                      const medObj = medicineMap[item.medicineId] || null;
                      return (
                        <article key={item.medicineId} className="section-subcard form-stack">
                          <div className="flex-between" style={{ alignItems: 'flex-start' }}>
                            <div>
                              <Link
                                to={`/medicines/${item.medicineId}`}
                                style={{ fontWeight: 700, fontSize: '1.02rem' }}
                              >
                                {item.medicineName}
                              </Link>
                              {item.medicineStrength && (
                                <span className="text-muted text-sm"> ({item.medicineStrength})</span>
                              )}
                              <div className="text-muted text-sm">
                                {item.dosageInstructions || item.frequency || 'Tracked medicine'}
                              </div>
                            </div>
                            <span className={`badge ${meta.badgeClass}`}>{meta.label}</span>
                          </div>

                          <ul className="info-list">
                            <li className="info-row">
                              <span className="info-key">Available Quantity</span>
                              <span className="info-val">
                                <strong>
                                  {item.availableQuantity} {item.unit}
                                </strong>
                              </span>
                            </li>
                            <li className="info-row">
                              <span className="info-key">Est. Daily Consumption</span>
                              <span className="info-val">
                                {item.estimatedDailyConsumption !== null
                                  ? `~${item.estimatedDailyConsumption} ${item.unit}/day`
                                  : 'Unavailable'}
                              </span>
                            </li>
                            <li className="info-row">
                              <span className="info-key">Est. Remaining Supply</span>
                              <span className="info-val">
                                {item.estimatedDaysRemaining !== null
                                  ? `~${item.estimatedDaysRemaining} days`
                                  : 'Estimate unavailable'}
                              </span>
                            </li>
                            <li className="info-row">
                              <span className="info-key">Est. Run-Out Date</span>
                              <span className="info-val">
                                {item.estimatedRunOutDate || 'Cannot calculate'}
                              </span>
                            </li>
                            <li className="info-row">
                              <span className="info-key">Refill Threshold</span>
                              <span className="info-val">
                                {item.thresholdType === 'quantity'
                                  ? `≤ ${item.thresholdQuantity} ${item.unit}`
                                  : item.thresholdType === 'both'
                                    ? `≤ ${item.thresholdDays} days or ≤ ${item.thresholdQuantity} ${item.unit}`
                                    : `≤ ${item.thresholdDays} days`}
                              </span>
                            </li>
                            <li className="info-row">
                              <span className="info-key">Last Refill Date</span>
                              <span className="info-val">
                                {item.lastRefillDate || 'Not recorded yet'}
                              </span>
                            </li>
                          </ul>

                          <div className="text-muted" style={{ fontSize: '0.76rem' }}>
                            {item.consumptionBasisLabel}
                            {item.autoDeductOnTaken ? ' · Auto-deduct on Taken: ON' : ''}
                          </div>

                          {canWrite && (
                            <div className="card-footer" style={{ paddingTop: '0.6rem' }}>
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                onClick={() =>
                                  setActionModal({ mode: 'refill', item, medicine: medObj })
                                }
                              >
                                <PackagePlus size={14} />
                                <span>Mark as Refilled</span>
                              </button>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() =>
                                  setActionModal({ mode: 'adjust', item, medicine: medObj })
                                }
                              >
                                <SlidersHorizontal size={14} />
                                <span>Adjust Qty</span>
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() =>
                                  setConfigModal({
                                    medicine: medObj || {
                                      docId: item.medicineId,
                                      medicineId: item.medicineId,
                                      patientId: item.userId,
                                      medicineName: item.medicineName,
                                      strength: item.medicineStrength,
                                    },
                                    existingInventory: item,
                                  })
                                }
                              >
                                <Settings size={14} />
                                <span>Settings</span>
                              </button>
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Upcoming Estimated Refill Dates */}
              {portfolio.upcomingRefills.length > 0 && (
                <div className="card">
                  <div className="card-top">
                    <div>
                      <h2 className="card-title">Upcoming Estimated Refill Dates</h2>
                      <p className="card-subtitle">
                        Prioritized by urgency and estimated run-out date.
                      </p>
                    </div>
                    <CalendarClock size={20} color="#0f766e" />
                  </div>
                  <div className="table-scroll">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Medicine</th>
                          <th>Available</th>
                          <th>Est. Refill Date</th>
                          <th>Est. Run-Out Date</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {portfolio.upcomingRefills.slice(0, 10).map((item) => {
                          const meta =
                            REFILL_STATUS_META[item.refillStatus] || REFILL_STATUS_META.sufficient;
                          return (
                            <tr key={item.medicineId}>
                              <td>
                                <strong>{item.medicineName}</strong>
                              </td>
                              <td>
                                {item.availableQuantity} {item.unit}
                              </td>
                              <td>{item.nextEstimatedRefillDate || 'Immediate'}</td>
                              <td>{item.estimatedRunOutDate || '—'}</td>
                              <td>
                                <span className={`badge ${meta.badgeClass}`}>{meta.label}</span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: REFILL HISTORY */}
          {activeTab === 'refill_history' && (
            <div className="card">
              <div className="card-top">
                <div>
                  <h2 className="card-title">Medicine Refill History ({refillHistory.length})</h2>
                  <p className="card-subtitle">
                    Permanent immutable record of all recorded medicine refill purchases.
                  </p>
                </div>
                <PackagePlus size={20} color="#0f766e" />
              </div>

              {refillHistory.length === 0 ? (
                <div className="empty-state">
                  <div className="text-muted text-sm">
                    No refills recorded yet. Use &quot;Mark as Refilled&quot; on any tracked
                    medicine when you purchase a refill.
                  </div>
                </div>
              ) : (
                <div className="table-scroll">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Medicine</th>
                        <th>Added</th>
                        <th>Stock Change</th>
                        <th>Refill Date</th>
                        <th>Notes</th>
                      </tr>
                    </thead>
                    <tbody>
                      {refillHistory.map((row) => (
                        <tr key={row.id || row.refillId}>
                          <td>
                            <strong>{row.medicineName}</strong>
                          </td>
                          <td>
                            <span className="badge badge-success">
                              +{row.quantityAdded} {row.unit}
                            </span>
                          </td>
                          <td>
                            {row.previousQuantity} → <strong>{row.newQuantity} {row.unit}</strong>
                          </td>
                          <td>{row.refillDate || formatDateValue(row.timestamp, true)}</td>
                          <td>{row.notes || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: INVENTORY ADJUSTMENTS */}
          {activeTab === 'adjustments' && (
            <div className="card">
              <div className="card-top">
                <div>
                  <h2 className="card-title">Inventory Adjustment History ({adjustments.length})</h2>
                  <p className="card-subtitle">
                    Immutable audit trail of every stock setup, refill, dose deduction, loss, and
                    manual correction.
                  </p>
                </div>
                <History size={20} color="#0f766e" />
              </div>

              {adjustments.length === 0 ? (
                <div className="empty-state">
                  <div className="text-muted text-sm">No inventory adjustments logged yet.</div>
                </div>
              ) : (
                <div className="table-scroll">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Medicine</th>
                        <th>Type</th>
                        <th>Change</th>
                        <th>Stock</th>
                        <th>Notes</th>
                        <th>Recorded</th>
                      </tr>
                    </thead>
                    <tbody>
                      {adjustments.map((adj) => (
                        <tr key={adj.id || adj.adjustmentId}>
                          <td>
                            <strong>{adj.medicineName}</strong>
                          </td>
                          <td>
                            <span className="badge badge-neutral">
                              {String(adj.adjustmentType || '').replace(/_/g, ' ')}
                            </span>
                          </td>
                          <td>
                            <strong>
                              {adj.quantityDelta >= 0 ? `+${adj.quantityDelta}` : adj.quantityDelta}{' '}
                              {adj.unit}
                            </strong>
                          </td>
                          <td>
                            {adj.previousQuantity} → {adj.newQuantity} {adj.unit}
                          </td>
                          <td>{adj.notes || '—'}</td>
                          <td>{formatDateValue(adj.timestamp, true)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* Modal: Inventory Setup / Threshold Settings */}
      <Modal
        open={Boolean(configModal)}
        wide
        title={
          configModal?.existingInventory
            ? `Inventory & Refill Settings — ${configModal.medicine?.medicineName}`
            : `Track Inventory — ${configModal?.medicine?.medicineName}`
        }
        onClose={() => !saving && setConfigModal(null)}
      >
        {configModal && (
          <InventoryConfigForm
            medicine={configModal.medicine}
            schedules={schedules}
            existingInventory={configModal.existingInventory}
            todayIso={todayIso}
            busy={saving}
            onSubmit={handleSaveConfig}
            onCancel={() => setConfigModal(null)}
          />
        )}
      </Modal>

      {/* Modal: Mark as Refilled / Manual Quantity Adjustment */}
      <Modal
        open={Boolean(actionModal)}
        title={
          actionModal?.mode === 'refill'
            ? `Mark as Refilled — ${actionModal?.item?.medicineName}`
            : `Adjust Quantity — ${actionModal?.item?.medicineName}`
        }
        onClose={() => !saving && setActionModal(null)}
      >
        {actionModal && (
          <RefillActionForm
            mode={actionModal.mode}
            item={actionModal.item}
            todayIso={todayIso}
            busy={saving}
            onSubmitRefill={handleRefillConfirm}
            onSubmitAdjust={handleAdjustConfirm}
            onCancel={() => setActionModal(null)}
          />
        )}
      </Modal>
    </div>
  );
}
