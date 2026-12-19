import { useMemo, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  Lock,
  Pill,
  Plus,
  RefreshCw,
  Search,
  User,
  Users,
  XCircle,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { AlertBanner } from '../../components/common/AlertBanner';
import { Modal } from '../../components/common/Modal';
import { StatusBadge } from '../../components/common/StatusBadge';
import { MedicineForm } from '../../components/medicines/MedicineForm';
import { MedicineScheduleForm } from '../../components/medicines/MedicineScheduleForm';
import { useAuth } from '../../hooks/useAuth';
import { useConnections } from '../../hooks/useConnections';
import { useMedicines } from '../../hooks/useMedicines';
import { useMedicineSchedules } from '../../hooks/useMedicineSchedules';
import {
  formatFrequencyLabel,
  formatTime12Hour,
  MEDICINE_SORT_OPTIONS,
  MEDICINE_STATUS_FILTERS,
} from '../../utils/medicineValidation';
import { sanitizePermissions } from '../../utils/validation';

/**
 * Unified Medicine Management hub available equally to every verified user.
 * Users always have full access to their own medicines and can switch to any connected
 * user's medicines according to the exact permissions that user granted them.
 */
export function MedicinesHubPage() {
  const { firebaseUser, userProfile } = useAuth();
  const { activeOutgoing } = useConnections();

  const [selectedOwnerId, setSelectedOwnerId] = useState('self');
  const [modalMode, setModalMode] = useState(null); // 'add' | 'edit' | 'schedule' | 'status'
  const [activeMedicine, setActiveMedicine] = useState(null);
  const [targetStatus, setTargetStatus] = useState('completed');
  const [statusReason, setStatusReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');

  // Connected users who granted viewMedicines or editMedicines
  const accessibleConnections = useMemo(
    () =>
      activeOutgoing.filter((c) => {
        const p = sanitizePermissions(c.permissions);
        return p.viewMedicines || p.editMedicines;
      }),
    [activeOutgoing]
  );

  const effectiveOwnerId =
    selectedOwnerId === 'self' ? firebaseUser?.uid : selectedOwnerId;

  const currentConnection = useMemo(
    () =>
      selectedOwnerId === 'self'
        ? null
        : accessibleConnections.find(
            (c) => (c.ownerId || c.patientId) === selectedOwnerId
          ) || null,
    [selectedOwnerId, accessibleConnections]
  );

  const isOwnWorkspace = selectedOwnerId === 'self' || effectiveOwnerId === firebaseUser?.uid;
  const activePerms = sanitizePermissions(currentConnection?.permissions);
  const canEditCurrent = isOwnWorkspace || activePerms.editMedicines;
  const canManagePrescriptions = isOwnWorkspace || activePerms.managePrescriptions;

  const editableOwnerIds = useMemo(
    () => (canEditCurrent && effectiveOwnerId ? [effectiveOwnerId] : []),
    [canEditCurrent, effectiveOwnerId]
  );

  const {
    schedules,
    addSchedule,
    refresh: refreshSchedules,
  } = useMedicineSchedules({ patientId: effectiveOwnerId });

  const {
    filteredMedicines,
    overviewStats,
    loading,
    error,
    search,
    setSearch,
    statusFilter,
    setStatusFilter,
    sortBy,
    setSortBy,
    resetFilters,
    refresh,
    addMedicine,
    editMedicine,
    changeMedicineStatus,
  } = useMedicines({
    patientId: effectiveOwnerId,
    editableOwnerIds,
    schedules,
  });

  const activeOwnerName = isOwnWorkspace
    ? `${userProfile?.fullName || 'My'} Profile`
    : currentConnection?.ownerName || 'Connected User';

  const handleSaveMedicine = async (values) => {
    setActionError('');
    setNotice('');
    setBusy(true);
    try {
      if (modalMode === 'edit' && activeMedicine) {
        await editMedicine({
          existingMedicine: activeMedicine,
          formValues: values,
          canManagePrescriptions,
        });
        setNotice(`Updated ${values.medicineName}.`);
      } else {
        const created = await addMedicine({
          formValues: { ...values, patientId: effectiveOwnerId },
          canManagePrescriptions,
        });
        if (values.administrationTimes?.length > 0) {
          await addSchedule({
            medicine: created,
            formValues: {
              frequency: values.frequency,
              customFrequency: values.customFrequency,
              scheduledTimes: values.administrationTimes,
              daysOfWeek: [],
              startDate: values.startDate,
              endDate: values.endDate,
              dosageInstructions: values.dosageInstructions,
              timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
              instructions: values.specialInstructions,
              requiresPharmacistReview: values.requiresPharmacistReview,
            },
          });
        }
        setNotice(`Added ${values.medicineName} (${created.medicineId}).`);
      }
      setModalMode(null);
      setActiveMedicine(null);
    } catch (err) {
      setActionError(err.message || 'Could not save medicine record.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSchedule = async (values) => {
    if (!activeMedicine) return;
    setActionError('');
    setNotice('');
    setBusy(true);
    try {
      await addSchedule({ medicine: activeMedicine, formValues: values });
      setNotice(`Schedule added for ${activeMedicine.medicineName}.`);
      setModalMode(null);
      setActiveMedicine(null);
    } catch (err) {
      setActionError(err.message || 'Could not create schedule.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmStatus = async () => {
    if (!activeMedicine) return;
    setActionError('');
    setNotice('');
    setBusy(true);
    try {
      await changeMedicineStatus({
        existingMedicine: activeMedicine,
        status: targetStatus,
        reason: statusReason,
      });
      await refreshSchedules();
      setNotice(`${activeMedicine.medicineName} marked as ${targetStatus}.`);
      setModalMode(null);
      setActiveMedicine(null);
      setStatusReason('');
    } catch (err) {
      setActionError(err.message || 'Could not update medicine status.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="container">
      <div className="page-header">
        <div>
          <h1 className="page-title">Medicine &amp; Schedule Management</h1>
          <p className="page-subtitle">
            Manage your own medicines and schedules, or switch to a connected user&apos;s workspace
            based on permissions they granted you.
          </p>
        </div>

        <div className="flex-row">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              refresh();
              refreshSchedules();
            }}
            disabled={loading}
          >
            <RefreshCw size={16} />
            <span>Refresh</span>
          </button>
          {canEditCurrent && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setActionError('');
                setActiveMedicine(null);
                setModalMode('add');
              }}
            >
              <Plus size={16} />
              <span>Add Medicine</span>
            </button>
          )}
        </div>
      </div>

      {/* Workspace Switcher */}
      <div className="workspace-switcher" role="group" aria-label="Choose care profile">
        <span className="text-sm text-muted" style={{ fontWeight: 600 }}>
          Viewing:
        </span>
        <button
          type="button"
          className={`tag-pill-btn ${selectedOwnerId === 'self' ? 'active' : ''}`}
          onClick={() => setSelectedOwnerId('self')}
        >
          <User size={15} />
          <span>My Medicines</span>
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
              onClick={() => setSelectedOwnerId(ownerId)}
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
                {p.editMedicines ? 'Can Edit' : 'View Only'}
              </span>
            </button>
          );
        })}
      </div>

      {!isOwnWorkspace && !canEditCurrent && (
        <div className="mb-2">
          <AlertBanner type="info">
            <div className="flex-row">
              <Lock size={16} />
              <span>
                Read-only view for <strong>{activeOwnerName}</strong> — they granted View Medicine
                Schedules but have not enabled Edit Medicine Records.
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

      {/* Overview Stats */}
      <div className="stats-grid">
        <div className="stat-card">
          <div>
            <div className="stat-label">Total Medicines</div>
            <div className="stat-value">{overviewStats.total}</div>
          </div>
          <Pill size={22} color="#0f766e" />
        </div>
        <div className="stat-card">
          <div>
            <div className="stat-label">Active</div>
            <div className="stat-value">{overviewStats.active}</div>
          </div>
          <CheckCircle2 size={22} color="#15803d" />
        </div>
        <div className="stat-card">
          <div>
            <div className="stat-label">Completed</div>
            <div className="stat-value">{overviewStats.completed}</div>
          </div>
          <CalendarClock size={22} color="#0369a1" />
        </div>
        <div className="stat-card">
          <div>
            <div className="stat-label">Discontinued</div>
            <div className="stat-value">{overviewStats.discontinued}</div>
          </div>
          <XCircle size={22} color="#b91c1c" />
        </div>
      </div>

      {/* Filters & Medicine List */}
      <div className="card form-stack">
        <div className="filter-toolbar">
          <div className="search-input-wrap">
            <Search size={17} className="search-input-icon" aria-hidden="true" />
            <input
              type="search"
              className="input"
              aria-label="Search medicines"
              placeholder="Search by medicine name, generic name, ID, or Rx reference..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <select
            className="select"
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            {MEDICINE_STATUS_FILTERS.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </select>

          <select
            className="select"
            aria-label="Sort medicines"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
          >
            {MEDICINE_SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {loading ? (
          <div className="flex-row" style={{ padding: '1.25rem 0' }}>
            <span className="spinner" />
            <span className="text-muted">Loading medicine records...</span>
          </div>
        ) : filteredMedicines.length === 0 ? (
          <div className="empty-state">
            <h3 style={{ margin: '0 0 0.35rem' }}>No medicines found</h3>
            <p className="text-muted text-sm" style={{ margin: '0 0 0.9rem' }}>
              {search || statusFilter !== 'all'
                ? 'Try clearing your search or status filter.'
                : `No medicines have been recorded for ${activeOwnerName} yet.`}
            </p>
            <div className="flex-row" style={{ justifyContent: 'center' }}>
              {(search || statusFilter !== 'all') && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={resetFilters}>
                  Clear Filters
                </button>
              )}
              {canEditCurrent && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    setActiveMedicine(null);
                    setModalMode('add');
                  }}
                >
                  <Plus size={15} />
                  <span>Add First Medicine</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="form-stack">
            {filteredMedicines.map((med) => {
              const medId = med.docId || med.medicineId;
              const medSchedules = schedules.filter((s) => s.medicineId === medId);

              return (
                <article key={medId} className="section-subcard form-stack">
                  <div className="flex-between">
                    <div>
                      <div className="flex-row">
                        <Link
                          to={`/medicines/${medId}`}
                          style={{ fontWeight: 700, fontSize: '1.04rem' }}
                        >
                          {med.medicineName} ({med.strength})
                        </Link>
                        <StatusBadge status={med.status} />
                        {med.prescriptionId && (
                          <span className="badge badge-info">Rx: {med.prescriptionId}</span>
                        )}
                      </div>
                      <div className="text-muted text-sm mt-1">
                        {med.dosageInstructions} · {formatFrequencyLabel(med)} ·{' '}
                        {med.administrationRoute}
                      </div>
                      <div className="text-muted text-sm">
                        Period: {med.startDate || '—'} to {med.endDate || 'Ongoing'}
                      </div>
                    </div>

                    <div className="flex-row">
                      <Link to={`/medicines/${medId}`} className="btn btn-secondary btn-sm">
                        View Details
                      </Link>
                      {canEditCurrent && (
                        <>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => {
                              setActionError('');
                              setActiveMedicine(med);
                              setModalMode('edit');
                            }}
                          >
                            Edit
                          </button>
                          {med.status === 'active' && (
                            <>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => {
                                  setActionError('');
                                  setActiveMedicine(med);
                                  setModalMode('schedule');
                                }}
                              >
                                <CalendarClock size={14} />
                                <span>+ Schedule</span>
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => {
                                  setActiveMedicine(med);
                                  setTargetStatus('completed');
                                  setStatusReason('');
                                  setModalMode('status');
                                }}
                              >
                                Complete
                              </button>
                              <button
                                type="button"
                                className="btn btn-danger-outline btn-sm"
                                onClick={() => {
                                  setActiveMedicine(med);
                                  setTargetStatus('discontinued');
                                  setStatusReason('');
                                  setModalMode('status');
                                }}
                              >
                                Discontinue
                              </button>
                            </>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  {medSchedules.length > 0 && (
                    <div className="flex-row">
                      {medSchedules.map((sch) => (
                        <span key={sch.docId || sch.scheduleId} className="time-chip">
                          {(sch.scheduledTimes || []).map(formatTime12Hour).join(', ')} ·{' '}
                          {sch.status}
                        </span>
                      ))}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Add / Edit Medicine Modal */}
      <Modal
        open={modalMode === 'add' || modalMode === 'edit'}
        title={
          modalMode === 'edit' && activeMedicine
            ? `Edit ${activeMedicine.medicineName}`
            : `Add Medicine · ${activeOwnerName}`
        }
        onClose={() => !busy && setModalMode(null)}
        wide
      >
        <MedicineForm
          initialMedicine={modalMode === 'edit' ? activeMedicine : null}
          preselectedPatientId={effectiveOwnerId}
          fixedOwnerLabel={activeOwnerName}
          canManagePrescriptions={canManagePrescriptions}
          submitting={busy}
          serverError={actionError}
          onSubmit={handleSaveMedicine}
          onCancel={() => setModalMode(null)}
        />
      </Modal>

      {/* Add Schedule Modal */}
      <Modal
        open={modalMode === 'schedule' && Boolean(activeMedicine)}
        title={`Add Schedule · ${activeMedicine?.medicineName || ''}`}
        onClose={() => !busy && setModalMode(null)}
        wide
      >
        {activeMedicine && (
          <MedicineScheduleForm
            medicine={activeMedicine}
            submitting={busy}
            serverError={actionError}
            onSubmit={handleSaveSchedule}
            onCancel={() => setModalMode(null)}
          />
        )}
      </Modal>

      {/* Complete / Discontinue Status Modal */}
      <Modal
        open={modalMode === 'status' && Boolean(activeMedicine)}
        title={targetStatus === 'completed' ? 'Mark Medicine Completed' : 'Discontinue Medicine'}
        onClose={() => !busy && setModalMode(null)}
      >
        <div className="form-stack">
          <AlertBanner type={targetStatus === 'completed' ? 'info' : 'warning'}>
            {targetStatus === 'completed'
              ? 'Marks this course as Completed and closes active schedules while preserving full history.'
              : 'Stops active schedules immediately while preserving all history and audit logs.'}
          </AlertBanner>
          <div className="form-field">
            <label htmlFor="hub-status-reason" className="form-label">
              Note / Reason (Optional)
            </label>
            <input
              id="hub-status-reason"
              type="text"
              className="input"
              value={statusReason}
              onChange={(e) => setStatusReason(e.target.value)}
              placeholder="Document reason or completion note"
            />
          </div>
          <div className="form-actions">
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              onClick={() => setModalMode(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className={`btn ${targetStatus === 'completed' ? 'btn-primary' : 'btn-danger'}`}
              disabled={busy}
              onClick={handleConfirmStatus}
            >
              {busy ? 'Updating...' : 'Confirm'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
