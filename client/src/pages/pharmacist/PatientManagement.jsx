import { useState } from 'react';
import {
  Clock,
  RefreshCw,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { AlertBanner } from '../../components/common/AlertBanner';
import { Modal } from '../../components/common/Modal';
import { PatientForm } from '../../components/patients/PatientForm';
import { PatientSearch } from '../../components/patients/PatientSearch';
import { PatientTable } from '../../components/patients/PatientTable';
import { useAuth } from '../../hooks/useAuth';
import { usePatients } from '../../hooks/usePatients';

export function PatientManagement({ embedded = false }) {
  const { userProfile } = useAuth();
  const navigate = useNavigate();
  const isAdmin = userProfile?.role === 'admin';

  const {
    patients,
    filteredPatients,
    stats,
    pharmacists,
    pharmacistMap,
    loading,
    loadingMore,
    error,
    hasMore,
    search,
    setSearch,
    statusFilter,
    setStatusFilter,
    pharmacistFilter,
    setPharmacistFilter,
    sortBy,
    setSortBy,
    resetFilters,
    refresh,
    loadMore,
    addPatient,
    editPatient,
    toggleStatus,
  } = usePatients();

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [editingPatient, setEditingPatient] = useState(null);
  const [statusTarget, setStatusTarget] = useState(null);

  const [submitting, setSubmitting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(null);
  const [formError, setFormError] = useState('');
  const [bannerSuccess, setBannerSuccess] = useState('');
  const [bannerError, setBannerError] = useState('');

  const handleOpenAdd = () => {
    setFormError('');
    setUploadProgress(null);
    setAddModalOpen(true);
  };

  const handleOpenEdit = (patient) => {
    setFormError('');
    setUploadProgress(null);
    setEditingPatient(patient);
  };

  const handleCreateSubmit = async ({ formValues, photoFile, assignedPharmacistId }) => {
    setFormError('');
    setBannerSuccess('');
    setSubmitting(true);
    try {
      const created = await addPatient({
        formValues,
        photoFile,
        assignedPharmacistId,
        onUploadProgress: setUploadProgress,
      });
      setAddModalOpen(false);
      setBannerSuccess(
        `Patient ${created.fullName} (${created.patientId}) registered and assigned successfully.`
      );
    } catch (err) {
      setFormError(err.message || 'Could not create patient record.');
    } finally {
      setSubmitting(false);
      setUploadProgress(null);
    }
  };

  const handleEditSubmit = async ({ formValues, photoFile }) => {
    if (!editingPatient) return;
    setFormError('');
    setBannerSuccess('');
    setSubmitting(true);
    try {
      const updated = await editPatient({
        patientDocId: editingPatient.docId || editingPatient.patientId,
        formValues,
        photoFile,
        onUploadProgress: setUploadProgress,
      });
      setEditingPatient(null);
      setBannerSuccess(`Updated patient record for ${updated.fullName} (${updated.patientId}).`);
    } catch (err) {
      setFormError(err.message || 'Could not save patient changes.');
    } finally {
      setSubmitting(false);
      setUploadProgress(null);
    }
  };

  const handleConfirmStatusChange = async () => {
    if (!statusTarget) return;
    const nextStatus = statusTarget.status === 'inactive' ? 'active' : 'inactive';
    setBannerError('');
    setBannerSuccess('');
    setSubmitting(true);
    try {
      const updated = await toggleStatus(
        statusTarget.docId || statusTarget.patientId,
        nextStatus
      );
      setStatusTarget(null);
      setBannerSuccess(
        nextStatus === 'inactive'
          ? `${updated.fullName} has been deactivated. All historical records remain preserved.`
          : `${updated.fullName} has been reactivated.`
      );
    } catch (err) {
      setBannerError(err.message || 'Failed to update patient status.');
      setStatusTarget(null);
    } finally {
      setSubmitting(false);
    }
  };

  const handleViewPatient = (patient) => {
    navigate(`/pharmacist/patients/${patient.docId || patient.patientId}`);
  };

  const Wrapper = embedded ? 'section' : 'div';
  const wrapperClass = embedded ? 'mt-3' : 'container';

  return (
    <Wrapper className={wrapperClass}>
      <div className="flex-between mb-2">
        <div>
          {embedded ? (
            <h2 style={{ margin: 0, fontSize: '1.35rem' }}>Patient Management</h2>
          ) : (
            <h1 style={{ margin: 0, fontSize: '1.6rem' }}>Patient Management</h1>
          )}
          <p className="text-muted text-sm" style={{ margin: '0.2rem 0 0' }}>
            {isAdmin
              ? 'Manage all Medi Reminder patient records and pharmacist assignments'
              : 'Create, search, and monitor patients assigned to your pharmacy care'}
          </p>
        </div>

        <div className="flex-row">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={refresh}
            disabled={loading}
          >
            <RefreshCw size={16} />
            <span>Refresh</span>
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={handleOpenAdd}>
            <UserPlus size={16} />
            <span>Add New Patient</span>
          </button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="stats-grid">
        <div className="stat-card">
          <div>
            <div className="stat-value">{stats.total}</div>
            <div className="stat-label">Total Patients</div>
          </div>
          <span
            className="stat-icon"
            style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}
            aria-hidden="true"
          >
            <Users size={22} />
          </span>
        </div>

        <div className="stat-card">
          <div>
            <div className="stat-value">{stats.active}</div>
            <div className="stat-label">Active Patients</div>
          </div>
          <span
            className="stat-icon"
            style={{ background: 'var(--success-bg)', color: 'var(--success)' }}
            aria-hidden="true"
          >
            <UserCheck size={22} />
          </span>
        </div>

        <div className="stat-card">
          <div>
            <div className="stat-value">{stats.inactive}</div>
            <div className="stat-label">Inactive Patients</div>
          </div>
          <span
            className="stat-icon"
            style={{ background: 'var(--surface-muted)', color: 'var(--text-muted)' }}
            aria-hidden="true"
          >
            <UserMinus size={22} />
          </span>
        </div>

        <div className="stat-card">
          <div>
            <div className="stat-value">{stats.recent}</div>
            <div className="stat-label">Recently Added (30d)</div>
          </div>
          <span
            className="stat-icon"
            style={{ background: 'var(--secondary-soft)', color: 'var(--secondary)' }}
            aria-hidden="true"
          >
            <Clock size={22} />
          </span>
        </div>
      </div>

      {error && (
        <div className="mb-2">
          <AlertBanner type="danger">{error}</AlertBanner>
        </div>
      )}
      {bannerError && (
        <div className="mb-2">
          <AlertBanner type="danger">{bannerError}</AlertBanner>
        </div>
      )}
      {bannerSuccess && (
        <div className="mb-2">
          <AlertBanner type="success">{bannerSuccess}</AlertBanner>
        </div>
      )}

      <div className="card form-stack">
        <PatientSearch
          search={search}
          onSearchChange={setSearch}
          statusFilter={statusFilter}
          onStatusFilterChange={setStatusFilter}
          sortBy={sortBy}
          onSortChange={setSortBy}
          pharmacists={pharmacists}
          pharmacistFilter={pharmacistFilter}
          onPharmacistFilterChange={setPharmacistFilter}
          showPharmacistFilter={isAdmin || pharmacists.length > 1}
          onReset={resetFilters}
          totalCount={patients.length}
          filteredCount={filteredPatients.length}
        />

        {loading ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '1.5rem 0' }}>
            <span className="spinner" />
            <span className="text-muted">Loading assigned patient records...</span>
          </div>
        ) : (
          <PatientTable
            patients={filteredPatients}
            pharmacistMap={pharmacistMap}
            onView={handleViewPatient}
            onEdit={handleOpenEdit}
            onToggleStatus={(patient) => setStatusTarget(patient)}
            pageSize={embedded ? 6 : 10}
            hasMoreRemote={hasMore}
            loadingMoreRemote={loadingMore}
            onLoadMoreRemote={loadMore}
            emptyTitle={
              patients.length === 0 ? 'No patients registered yet' : 'No matching patients found'
            }
            emptyDescription={
              patients.length === 0
                ? 'Click "Add New Patient" to create your first patient profile.'
                : 'Try adjusting your search keywords, status filter, or sort selection.'
            }
            onClearFilters={patients.length > 0 ? resetFilters : null}
          />
        )}
      </div>

      {/* Add Patient Modal */}
      <Modal
        open={addModalOpen}
        title="Register New Patient"
        onClose={() => !submitting && setAddModalOpen(false)}
        wide
      >
        <PatientForm
          onSubmit={handleCreateSubmit}
          onCancel={() => setAddModalOpen(false)}
          submitting={submitting}
          uploadProgress={uploadProgress}
          serverError={formError}
          showPharmacistSelector={isAdmin}
          pharmacists={pharmacists}
        />
      </Modal>

      {/* Edit Patient Modal */}
      <Modal
        open={Boolean(editingPatient)}
        title={`Edit Patient · ${editingPatient?.patientId || ''}`}
        onClose={() => !submitting && setEditingPatient(null)}
        wide
      >
        {editingPatient && (
          <PatientForm
            initialPatient={editingPatient}
            onSubmit={handleEditSubmit}
            onCancel={() => setEditingPatient(null)}
            submitting={submitting}
            uploadProgress={uploadProgress}
            serverError={formError}
          />
        )}
      </Modal>

      {/* Deactivate / Reactivate Confirmation Modal */}
      <Modal
        open={Boolean(statusTarget)}
        title={
          statusTarget?.status === 'inactive'
            ? 'Reactivate Patient Record'
            : 'Deactivate Patient Record'
        }
        onClose={() => !submitting && setStatusTarget(null)}
      >
        {statusTarget && (
          <div className="form-stack">
            <AlertBanner type={statusTarget.status === 'inactive' ? 'info' : 'warning'}>
              {statusTarget.status === 'inactive' ? (
                <>
                  Reactivating <strong>{statusTarget.fullName}</strong> ({statusTarget.patientId})
                  will mark their profile as <strong>Active</strong> again.
                </>
              ) : (
                <>
                  Deactivating <strong>{statusTarget.fullName}</strong> ({statusTarget.patientId})
                  sets their status to <strong>Inactive</strong>. Medical, prescription, and
                  historical records are <strong>preserved</strong> and will not be deleted.
                </>
              )}
            </AlertBanner>

            <div className="flex-row">
              <button
                type="button"
                className="btn btn-secondary"
                style={{ flex: 1 }}
                onClick={() => setStatusTarget(null)}
                disabled={submitting}
              >
                Cancel
              </button>
              <button
                type="button"
                className={`btn ${
                  statusTarget.status === 'inactive' ? 'btn-primary' : 'btn-danger'
                }`}
                style={{ flex: 1 }}
                onClick={handleConfirmStatusChange}
                disabled={submitting}
              >
                {submitting
                  ? 'Updating...'
                  : statusTarget.status === 'inactive'
                    ? 'Confirm Reactivation'
                    : 'Confirm Deactivation'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </Wrapper>
  );
}
