import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRightLeft, Edit3, Pill, Power, PowerOff } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertBanner } from '../../components/common/AlertBanner';
import { LoadingScreen } from '../../components/common/LoadingScreen';
import { Modal } from '../../components/common/Modal';
import { PatientDetails } from '../../components/patients/PatientDetails';
import { PatientForm } from '../../components/patients/PatientForm';
import { useAuth } from '../../hooks/useAuth';
import { fetchSchedulesForPatient } from '../../services/medicineScheduleService';
import { fetchMedicinesForPatient } from '../../services/medicineService';
import {
  getPatientAssignments,
  getPatientById,
  getPharmacistSummary,
  listApprovedPharmacists,
  reassignPatientPharmacist,
  setPatientStatus,
  updatePatientByPharmacist,
} from '../../services/patientService';

export function PharmacistPatientDetailsPage() {
  const { patientId } = useParams();
  const { firebaseUser, userProfile } = useAuth();
  const navigate = useNavigate();

  const isAdmin = userProfile?.role === 'admin';

  const [patient, setPatient] = useState(null);
  const [assignedPharmacist, setAssignedPharmacist] = useState(null);
  const [assignments, setAssignments] = useState([]);
  const [approvedPharmacists, setApprovedPharmacists] = useState([]);
  const [patientMedicines, setPatientMedicines] = useState([]);
  const [patientSchedules, setPatientSchedules] = useState([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [editOpen, setEditOpen] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [reassignOpen, setReassignOpen] = useState(false);

  const [selectedPharmacistId, setSelectedPharmacistId] = useState('');
  const [reassignReason, setReassignReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(null);
  const [modalError, setModalError] = useState('');

  const loadRecord = useCallback(async () => {
    if (!patientId || !firebaseUser) return;
    setLoading(true);
    setError('');
    try {
      const record = await getPatientById(patientId);
      if (!record) {
        setError('Patient record was not found or you do not have access to view it.');
        setPatient(null);
        return;
      }

      if (!isAdmin && record.assignedPharmacistId !== firebaseUser.uid) {
        setError('You are not authorized to view a patient assigned to another pharmacist.');
        setPatient(null);
        return;
      }

      setPatient(record);

      const docId = record.docId || record.patientId;
      const [pharm, history, allApproved, meds, schs] = await Promise.all([
        getPharmacistSummary(record.assignedPharmacistId).catch(() => null),
        getPatientAssignments(docId).catch(() => []),
        listApprovedPharmacists().catch(() => []),
        fetchMedicinesForPatient(docId).catch(() => []),
        fetchSchedulesForPatient(docId).catch(() => []),
      ]);

      setAssignedPharmacist(pharm);
      setAssignments(history);
      setApprovedPharmacists(allApproved);
      setPatientMedicines(meds);
      setPatientSchedules(schs);
    } catch (err) {
      setError(
        err.code === 'permission-denied'
          ? 'Access denied: you are not authorized to access this patient record.'
          : err.message || 'Unable to load patient details.'
      );
      setPatient(null);
    } finally {
      setLoading(false);
    }
  }, [patientId, firebaseUser, isAdmin]);

  useEffect(() => {
    loadRecord();
  }, [loadRecord]);

  const pharmacistMap = useMemo(() => {
    const map = {};
    for (const ph of approvedPharmacists) {
      map[ph.userId] = ph;
    }
    if (assignedPharmacist) {
      map[assignedPharmacist.userId] = assignedPharmacist;
    }
    return map;
  }, [approvedPharmacists, assignedPharmacist]);

  const handleEditSave = async ({ formValues, photoFile }) => {
    setModalError('');
    setNotice('');
    setBusy(true);
    try {
      const updated = await updatePatientByPharmacist({
        patientDocId: patient.docId || patient.patientId,
        formValues,
        photoFile,
        onUploadProgress: setUploadProgress,
      });
      setPatient(updated);
      setEditOpen(false);
      setNotice('Patient information updated successfully.');
    } catch (err) {
      setModalError(err.message || 'Failed to update patient details.');
    } finally {
      setBusy(false);
      setUploadProgress(null);
    }
  };

  const handleToggleStatus = async () => {
    if (!patient) return;
    const nextStatus = patient.status === 'inactive' ? 'active' : 'inactive';
    setBusy(true);
    setNotice('');
    setError('');
    try {
      const updated = await setPatientStatus(
        patient.docId || patient.patientId,
        nextStatus,
        firebaseUser.uid
      );
      setPatient(updated);
      setStatusOpen(false);
      setNotice(
        nextStatus === 'inactive'
          ? 'Patient deactivated. All clinical and historical records are preserved.'
          : 'Patient reactivated successfully.'
      );
    } catch (err) {
      setError(err.message || 'Failed to update patient status.');
      setStatusOpen(false);
    } finally {
      setBusy(false);
    }
  };

  const handleReassignSubmit = async (e) => {
    e.preventDefault();
    setModalError('');
    if (!selectedPharmacistId) {
      setModalError('Please select an approved pharmacist.');
      return;
    }
    if (selectedPharmacistId === patient.assignedPharmacistId) {
      setModalError('This pharmacist is already assigned to the patient.');
      return;
    }

    setBusy(true);
    try {
      const target = await reassignPatientPharmacist({
        patientDocId: patient.docId || patient.patientId,
        newPharmacistId: selectedPharmacistId,
        assignedBy: firebaseUser.uid,
        reason: reassignReason || 'Pharmacist handoff / reassignment',
      });
      setReassignOpen(false);
      if (!isAdmin && selectedPharmacistId !== firebaseUser.uid) {
        navigate('/pharmacist/patients', { replace: true });
        return;
      }
      setNotice(`Patient reassigned to ${target.fullName}.`);
      await loadRecord();
    } catch (err) {
      setModalError(err.message || 'Reassignment failed.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <LoadingScreen message="Loading patient details..." />;
  }

  return (
    <div className="container">
      <div className="mb-2">
        <Link to="/pharmacist/patients" className="btn btn-secondary btn-sm">
          <ArrowLeft size={16} />
          <span>Back to Patient Management</span>
        </Link>
      </div>

      {error && (
        <div className="mb-2">
          <AlertBanner type="danger">{error}</AlertBanner>
        </div>
      )}
      {notice && (
        <div className="mb-2">
          <AlertBanner type="success">{notice}</AlertBanner>
        </div>
      )}

      {patient && (
        <PatientDetails
          patient={patient}
          assignedPharmacist={assignedPharmacist}
          assignments={assignments}
          pharmacistMap={pharmacistMap}
          medicines={patientMedicines}
          schedules={patientSchedules}
          canManageMedicines
          onAddMedicine={() =>
            navigate(`/pharmacist/medicines/new?patientId=${patient.docId || patient.patientId}`)
          }
          onViewMedicine={(m) => navigate(`/pharmacist/medicines/${m.docId || m.medicineId}`)}
          headerActions={
            <>
              <Link
                to={`/pharmacist/medicines/new?patientId=${patient.docId || patient.patientId}`}
                className="btn btn-primary btn-sm"
              >
                <Pill size={16} />
                <span>Add Medicine</span>
              </Link>

              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setModalError('');
                  setEditOpen(true);
                }}
              >
                <Edit3 size={16} />
                <span>Edit Patient</span>
              </button>

              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setModalError('');
                  setSelectedPharmacistId('');
                  setReassignReason('');
                  setReassignOpen(true);
                }}
              >
                <ArrowRightLeft size={16} />
                <span>Reassign Pharmacist</span>
              </button>

              <button
                type="button"
                className={`btn btn-sm ${
                  patient.status === 'inactive' ? 'btn-primary' : 'btn-danger-outline'
                }`}
                onClick={() => setStatusOpen(true)}
              >
                {patient.status === 'inactive' ? <Power size={16} /> : <PowerOff size={16} />}
                <span>
                  {patient.status === 'inactive' ? 'Reactivate Patient' : 'Deactivate Patient'}
                </span>
              </button>
            </>
          }
        />
      )}

      {/* Edit Modal */}
      <Modal
        open={editOpen}
        title={`Edit Patient · ${patient?.patientId || ''}`}
        onClose={() => !busy && setEditOpen(false)}
        wide
      >
        {patient && (
          <PatientForm
            initialPatient={patient}
            onSubmit={handleEditSave}
            onCancel={() => setEditOpen(false)}
            submitting={busy}
            uploadProgress={uploadProgress}
            serverError={modalError}
          />
        )}
      </Modal>

      {/* Reassign Pharmacist Modal */}
      <Modal
        open={reassignOpen}
        title="Reassign Patient to Approved Pharmacist"
        onClose={() => !busy && setReassignOpen(false)}
      >
        <form className="form-stack" onSubmit={handleReassignSubmit}>
          {modalError && <AlertBanner type="danger">{modalError}</AlertBanner>}

          <AlertBanner type="warning">
            Reassigning <strong>{patient?.fullName}</strong> transfers management access to the
            selected approved pharmacist and records the transfer in assignment history.
          </AlertBanner>

          <div className="form-field">
            <label htmlFor="reassign-pharmacist" className="form-label">
              Select Approved Pharmacist
            </label>
            <select
              id="reassign-pharmacist"
              className="select"
              value={selectedPharmacistId}
              onChange={(e) => setSelectedPharmacistId(e.target.value)}
              required
            >
              <option value="">Choose a verified pharmacist...</option>
              {approvedPharmacists
                .filter((ph) => ph.userId !== patient?.assignedPharmacistId)
                .map((ph) => (
                  <option key={ph.userId} value={ph.userId}>
                    {ph.fullName} — {ph.pharmacyName || 'Licensed Pharmacy'}
                  </option>
                ))}
            </select>
            {approvedPharmacists.filter((ph) => ph.userId !== patient?.assignedPharmacistId)
              .length === 0 && (
              <span className="field-hint">
                No other approved pharmacists are currently available for transfer.
              </span>
            )}
          </div>

          <div className="form-field">
            <label htmlFor="reassign-reason" className="form-label">
              Reason for Reassignment (Optional)
            </label>
            <input
              id="reassign-reason"
              type="text"
              className="input"
              value={reassignReason}
              onChange={(e) => setReassignReason(e.target.value)}
              placeholder="e.g., Pharmacy transfer, patient relocation"
            />
          </div>

          <div className="flex-row">
            <button
              type="button"
              className="btn btn-secondary"
              style={{ flex: 1 }}
              onClick={() => setReassignOpen(false)}
              disabled={busy}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              style={{ flex: 1 }}
              disabled={busy || !selectedPharmacistId}
            >
              {busy ? 'Reassigning...' : 'Confirm Reassignment'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Status Confirmation Modal */}
      <Modal
        open={statusOpen}
        title={patient?.status === 'inactive' ? 'Reactivate Patient' : 'Deactivate Patient'}
        onClose={() => !busy && setStatusOpen(false)}
      >
        <div className="form-stack">
          <AlertBanner type={patient?.status === 'inactive' ? 'info' : 'warning'}>
            {patient?.status === 'inactive'
              ? 'This will restore Active status for this patient profile.'
              : 'Deactivating sets the patient to Inactive without deleting any medical or historical records.'}
          </AlertBanner>
          <div className="flex-row">
            <button
              type="button"
              className="btn btn-secondary"
              style={{ flex: 1 }}
              onClick={() => setStatusOpen(false)}
              disabled={busy}
            >
              Cancel
            </button>
            <button
              type="button"
              className={`btn ${patient?.status === 'inactive' ? 'btn-primary' : 'btn-danger'}`}
              style={{ flex: 1 }}
              onClick={handleToggleStatus}
              disabled={busy}
            >
              {busy ? 'Updating...' : 'Confirm'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
