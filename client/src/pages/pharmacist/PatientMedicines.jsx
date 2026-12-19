import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  History,
  Pill,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertBanner } from '../../components/common/AlertBanner';
import { Modal } from '../../components/common/Modal';
import { MedicineForm } from '../../components/medicines/MedicineForm';
import { MedicineTable } from '../../components/medicines/MedicineTable';
import { useAuth } from '../../hooks/useAuth';
import { useMedicines } from '../../hooks/useMedicines';
import { useMedicineSchedules } from '../../hooks/useMedicineSchedules';
import { usePatients } from '../../hooks/usePatients';
import { createMedicineSchedule } from '../../services/medicineScheduleService';
import {
  getBrowserTimezone,
  MEDICINE_SORT_OPTIONS,
  MEDICINE_STATUS_FILTERS,
  normalizeTimes,
} from '../../utils/medicineValidation';

export function PatientMedicines() {
  const { firebaseUser } = useAuth();
  const navigate = useNavigate();
  const { patients } = usePatients();

  const patientMap = useMemo(() => {
    const map = {};
    for (const p of patients) {
      map[p.docId || p.patientId] = p;
      if (p.patientId) map[p.patientId] = p;
    }
    return map;
  }, [patients]);

  const { schedules, refresh: refreshSchedules } = useMedicineSchedules();

  const {
    medicines,
    filteredMedicines,
    overviewStats,
    loading,
    loadingMore,
    error,
    hasMore,
    search,
    setSearch,
    statusFilter,
    setStatusFilter,
    patientFilter,
    setPatientFilter,
    startDateFrom,
    setStartDateFrom,
    endDateTo,
    setEndDateTo,
    sortBy,
    setSortBy,
    resetFilters,
    refresh,
    loadMore,
    addMedicine,
    editMedicine,
    changeMedicineStatus,
  } = useMedicines({ patientMap, schedules });

  const scheduleCountByMedicine = useMemo(() => {
    const counts = {};
    for (const sch of schedules) {
      if (sch.status === 'active' || sch.status === 'paused') {
        counts[sch.medicineId] = (counts[sch.medicineId] || 0) + 1;
      }
    }
    return counts;
  }, [schedules]);

  const [addOpen, setAddOpen] = useState(false);
  const [editingMedicine, setEditingMedicine] = useState(null);
  const [statusModal, setStatusModal] = useState(null); // { medicine, targetStatus }
  const [statusReason, setStatusReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState('');
  const [notice, setNotice] = useState('');
  const [pageError, setPageError] = useState('');

  const handleAddSubmit = async (formValues) => {
    setModalError('');
    setNotice('');
    setSubmitting(true);
    try {
      const targetPatient = patientMap[formValues.patientId];
      const created = await addMedicine({
        formValues,
        targetPharmacistId: targetPatient?.assignedPharmacistId || null,
      });

      const times = normalizeTimes(formValues.administrationTimes || []);
      if (times.length > 0) {
        await createMedicineSchedule({
          medicine: created,
          formValues: {
            frequency: formValues.frequency,
            customFrequency: formValues.customFrequency,
            scheduledTimes: times,
            daysOfWeek: [],
            startDate: formValues.startDate,
            endDate: formValues.endDate || '',
            dosageInstructions: formValues.dosageInstructions,
            instructions: formValues.specialInstructions || '',
            timezone: getBrowserTimezone(),
            requiresPharmacistReview: Boolean(formValues.requiresPharmacistReview),
          },
          existingSchedules: [],
          createdBy: firebaseUser.uid,
        });
        refreshSchedules();
      }

      setAddOpen(false);
      setNotice(
        `Added ${created.medicineName} (${created.medicineId})${
          times.length > 0 ? ' with its initial reminder schedule' : ''
        } and logged an audit entry.`
      );
    } catch (err) {
      setModalError(err.message || 'Could not add medicine record.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEditSubmit = async (formValues) => {
    if (!editingMedicine) return;
    setModalError('');
    setNotice('');
    setSubmitting(true);
    try {
      const updated = await editMedicine({
        existingMedicine: editingMedicine,
        formValues,
      });
      setEditingMedicine(null);
      setNotice(`Updated ${updated.medicineName} (${updated.medicineId}).`);
    } catch (err) {
      setModalError(err.message || 'Could not update medicine record.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusConfirm = async () => {
    if (!statusModal) return;
    setPageError('');
    setNotice('');
    setSubmitting(true);
    try {
      const updated = await changeMedicineStatus({
        existingMedicine: statusModal.medicine,
        status: statusModal.targetStatus,
        reason: statusReason,
      });
      setStatusModal(null);
      setStatusReason('');
      setNotice(
        `${updated.medicineName} marked as ${statusModal.targetStatus}. All historical records and audit logs remain preserved.`
      );
      refreshSchedules();
    } catch (err) {
      setPageError(err.message || 'Failed to update medicine status.');
      setStatusModal(null);
    } finally {
      setSubmitting(false);
    }
  };

  const hasFilters =
    Boolean(search.trim()) ||
    statusFilter !== 'all' ||
    patientFilter !== 'all' ||
    Boolean(startDateFrom) ||
    Boolean(endDateTo) ||
    sortBy !== 'newest';

  return (
    <div className="container">
      <div className="flex-between mb-2">
        <div>
          <h1 style={{ margin: 0, fontSize: '1.6rem' }}>Medicine Management</h1>
          <p className="text-muted text-sm" style={{ margin: '0.2rem 0 0' }}>
            Search, review, update, and manage verified patient medicines and treatment periods
          </p>
        </div>

        <div className="flex-row">
          <Link to="/pharmacist/medicines/history" className="btn btn-secondary btn-sm">
            <History size={16} />
            <span>Audit History</span>
          </Link>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              refresh();
              refreshSchedules();
            }}
            disabled={loading}
          >
            <RefreshCw size={16} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => {
              setModalError('');
              setAddOpen(true);
            }}
          >
            <Plus size={16} />
            <span>Add Medicine</span>
          </button>
        </div>
      </div>

      {/* Medicine Overview Statistics Cards */}
      <div className="stats-grid-5" role="region" aria-label="Medicine Management Statistics">
        <div
          className="stat-card"
          style={{ cursor: 'pointer' }}
          onClick={() => setStatusFilter('all')}
        >
          <div>
            <div className="stat-value">{overviewStats.total}</div>
            <div className="stat-label">Total Medicines</div>
          </div>
          <span
            className="stat-icon"
            style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}
            aria-hidden="true"
          >
            <Pill size={20} />
          </span>
        </div>

        <div
          className="stat-card"
          style={{ cursor: 'pointer' }}
          onClick={() => setStatusFilter('active')}
        >
          <div>
            <div className="stat-value">{overviewStats.active}</div>
            <div className="stat-label">Active</div>
          </div>
          <span
            className="stat-icon"
            style={{ background: 'var(--success-bg)', color: 'var(--success)' }}
            aria-hidden="true"
          >
            <Pill size={20} />
          </span>
        </div>

        <div
          className="stat-card"
          style={{ cursor: 'pointer' }}
          onClick={() => setStatusFilter('completed')}
        >
          <div>
            <div className="stat-value">{overviewStats.completed}</div>
            <div className="stat-label">Completed</div>
          </div>
          <span
            className="stat-icon"
            style={{ background: 'var(--secondary-soft)', color: 'var(--secondary)' }}
            aria-hidden="true"
          >
            <CheckCircle2 size={20} />
          </span>
        </div>

        <div
          className="stat-card"
          style={{ cursor: 'pointer' }}
          onClick={() => setStatusFilter('discontinued')}
        >
          <div>
            <div className="stat-value">{overviewStats.discontinued}</div>
            <div className="stat-label">Discontinued</div>
          </div>
          <span
            className="stat-icon"
            style={{ background: 'var(--danger-bg)', color: 'var(--danger)' }}
            aria-hidden="true"
          >
            <Ban size={20} />
          </span>
        </div>

        <div className="stat-card">
          <div>
            <div className="stat-value">{overviewStats.reviewRequired}</div>
            <div className="stat-label">Review Required</div>
          </div>
          <span
            className="stat-icon"
            style={{ background: 'var(--warning-bg)', color: 'var(--warning)' }}
            aria-hidden="true"
          >
            <AlertTriangle size={20} />
          </span>
        </div>
      </div>

      {error && (
        <div className="mb-2">
          <AlertBanner type="danger">{error}</AlertBanner>
        </div>
      )}
      {pageError && (
        <div className="mb-2">
          <AlertBanner type="danger">{pageError}</AlertBanner>
        </div>
      )}
      {notice && (
        <div className="mb-2">
          <AlertBanner type="success">{notice}</AlertBanner>
        </div>
      )}

      <div className="card form-stack">
        <div className="filter-grid-meds">
          <div className="form-field">
            <label htmlFor="med-search-input" className="form-label">
              Search Medicines
            </label>
            <div className="search-input-wrap">
              <Search size={18} className="search-input-icon" aria-hidden="true" />
              <input
                id="med-search-input"
                type="search"
                className="input"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Name, generic, MED ID, patient name/ID, Rx..."
              />
            </div>
          </div>

          <div className="form-field">
            <label htmlFor="med-status-filter" className="form-label">
              Status
            </label>
            <select
              id="med-status-filter"
              className="select"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              {MEDICINE_STATUS_FILTERS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="form-field">
            <label htmlFor="med-patient-filter" className="form-label">
              Patient
            </label>
            <select
              id="med-patient-filter"
              className="select"
              value={patientFilter}
              onChange={(e) => setPatientFilter(e.target.value)}
            >
              <option value="all">All Assigned Patients</option>
              {patients.map((p) => {
                const id = p.docId || p.patientId;
                return (
                  <option key={id} value={id}>
                    {p.fullName} ({p.patientId})
                  </option>
                );
              })}
            </select>
          </div>

          <div className="form-field">
            <label htmlFor="med-sort-select" className="form-label">
              Sort By
            </label>
            <select
              id="med-sort-select"
              className="select"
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
        </div>

        <div className="flex-between">
          <div className="flex-row">
            <div className="form-field">
              <label htmlFor="med-start-filter" className="form-label text-sm">
                Start Date From
              </label>
              <input
                id="med-start-filter"
                type="date"
                className="input"
                style={{ minHeight: 38 }}
                value={startDateFrom}
                onChange={(e) => setStartDateFrom(e.target.value)}
              />
            </div>

            <div className="form-field">
              <label htmlFor="med-end-filter" className="form-label text-sm">
                End Date Before
              </label>
              <input
                id="med-end-filter"
                type="date"
                className="input"
                style={{ minHeight: 38 }}
                value={endDateTo}
                onChange={(e) => setEndDateTo(e.target.value)}
              />
            </div>
          </div>

          <div className="flex-row">
            <span className="text-muted text-sm">
              Showing <strong>{filteredMedicines.length}</strong> of{' '}
              <strong>{medicines.length}</strong> medicines
            </span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={resetFilters}
              disabled={!hasFilters}
            >
              <RotateCcw size={15} />
              <span>Reset Filters</span>
            </button>
          </div>
        </div>

        {loading ? (
          <div className="flex-row" style={{ padding: '1.25rem 0' }}>
            <span className="spinner" />
            <span className="text-muted">Loading medicine records...</span>
          </div>
        ) : (
          <MedicineTable
            medicines={filteredMedicines}
            schedules={schedules}
            patientMap={patientMap}
            scheduleCountByMedicine={scheduleCountByMedicine}
            onView={(med) => navigate(`/pharmacist/medicines/${med.docId || med.medicineId}`)}
            onEdit={(med) => {
              setModalError('');
              setEditingMedicine(med);
            }}
            onComplete={(med) => {
              setStatusReason('');
              setStatusModal({ medicine: med, targetStatus: 'completed' });
            }}
            onDiscontinue={(med) => {
              setStatusReason('');
              setStatusModal({ medicine: med, targetStatus: 'discontinued' });
            }}
            hasMoreRemote={hasMore}
            loadingMoreRemote={loadingMore}
            onLoadMoreRemote={loadMore}
            emptyTitle={
              medicines.length === 0 ? 'No medicines added yet' : 'No matching medicines found'
            }
            emptyDescription={
              medicines.length === 0
                ? 'Click "Add Medicine" to record a verified prescription medicine for an assigned patient.'
                : 'Try adjusting your search keywords, status, patient, or date filters.'
            }
            onClearFilters={medicines.length > 0 ? resetFilters : null}
          />
        )}
      </div>

      {/* Add Medicine Modal */}
      <Modal
        open={addOpen}
        title="Add Medicine Record"
        onClose={() => !submitting && setAddOpen(false)}
        wide
      >
        <MedicineForm
          patients={patients}
          onSubmit={handleAddSubmit}
          onCancel={() => setAddOpen(false)}
          submitting={submitting}
          serverError={modalError}
        />
      </Modal>

      {/* Edit Medicine Modal */}
      <Modal
        open={Boolean(editingMedicine)}
        title={`Edit Medicine · ${editingMedicine?.medicineId || ''}`}
        onClose={() => !submitting && setEditingMedicine(null)}
        wide
      >
        {editingMedicine && (
          <MedicineForm
            patients={patients}
            initialMedicine={editingMedicine}
            onSubmit={handleEditSubmit}
            onCancel={() => setEditingMedicine(null)}
            submitting={submitting}
            serverError={modalError}
          />
        )}
      </Modal>

      {/* Complete / Discontinue Confirmation Modal */}
      <Modal
        open={Boolean(statusModal)}
        title={
          statusModal?.targetStatus === 'completed'
            ? 'Mark Medicine as Completed'
            : 'Discontinue Medicine'
        }
        onClose={() => !submitting && setStatusModal(null)}
      >
        {statusModal && (
          <div className="form-stack">
            <AlertBanner type={statusModal.targetStatus === 'completed' ? 'info' : 'warning'}>
              {statusModal.targetStatus === 'completed' ? (
                <>
                  Marking <strong>{statusModal.medicine.medicineName}</strong> as{' '}
                  <strong>Completed</strong> will close its active schedules while preserving all
                  historical records.
                </>
              ) : (
                <>
                  Discontinuing <strong>{statusModal.medicine.medicineName}</strong> will stop all
                  active schedules immediately and log an immutable audit entry. Historical records
                  are never deleted.
                </>
              )}
            </AlertBanner>

            <div className="form-field">
              <label htmlFor="med-status-reason" className="form-label">
                Clinical / Administrative Note (Optional)
              </label>
              <input
                id="med-status-reason"
                type="text"
                className="input"
                value={statusReason}
                onChange={(e) => setStatusReason(e.target.value)}
                placeholder="e.g., Course finished, prescriber switched therapy"
              />
            </div>

            <div className="flex-row">
              <button
                type="button"
                className="btn btn-secondary"
                style={{ flex: 1 }}
                onClick={() => setStatusModal(null)}
                disabled={submitting}
              >
                Cancel
              </button>
              <button
                type="button"
                className={`btn ${
                  statusModal.targetStatus === 'completed' ? 'btn-primary' : 'btn-danger'
                }`}
                style={{ flex: 1 }}
                onClick={handleStatusConfirm}
                disabled={submitting}
              >
                {submitting
                  ? 'Updating...'
                  : statusModal.targetStatus === 'completed'
                    ? 'Confirm Completed'
                    : 'Confirm Discontinue'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
