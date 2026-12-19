import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { AlertBanner } from '../../components/common/AlertBanner';
import { LoadingScreen } from '../../components/common/LoadingScreen';
import { Modal } from '../../components/common/Modal';
import { MedicineDetailsView } from '../../components/medicines/MedicineDetails';
import { MedicineForm } from '../../components/medicines/MedicineForm';
import { MedicineScheduleForm } from '../../components/medicines/MedicineScheduleForm';
import { useAuth } from '../../hooks/useAuth';
import { getConnectionRecord } from '../../services/connectionService';
import { fetchAuditLogsForMedicine } from '../../services/medicineAuditService';
import {
  createMedicineSchedule,
  fetchSchedulesForMedicine,
  updateMedicineSchedule,
  updateScheduleStatus,
} from '../../services/medicineScheduleService';
import {
  getMedicineById,
  updateMedicineRecord,
  updateMedicineStatus,
} from '../../services/medicineService';
import { getPatientById } from '../../services/patientService';
import { sanitizePermissions } from '../../utils/validation';

export function MedicineDetailsPage() {
  const { medicineId } = useParams();
  const { firebaseUser } = useAuth();

  const [medicine, setMedicine] = useState(null);
  const [patient, setPatient] = useState(null);
  const [schedules, setSchedules] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [canManage, setCanManage] = useState(false);
  const [canManagePrescriptions, setCanManagePrescriptions] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [editOpen, setEditOpen] = useState(false);
  const [scheduleModal, setScheduleModal] = useState(null);
  const [statusModal, setStatusModal] = useState(null);
  const [statusReason, setStatusReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [modalError, setModalError] = useState('');

  const loadAll = useCallback(async () => {
    if (!medicineId || !firebaseUser) return;
    setLoading(true);
    setError('');
    try {
      const med = await getMedicineById(medicineId);
      if (!med) {
        setError('Medicine record not found or you do not have permission to view it.');
        setMedicine(null);
        return;
      }

      const isOwner = med.patientId === firebaseUser.uid;
      let allowView = isOwner;
      let allowEdit = isOwner;
      let allowRx = isOwner;
      let allowHistory = isOwner;

      if (!isOwner) {
        // Strictly directional: access to `med.patientId`'s medicine depends ONLY on what
        // `med.patientId` explicitly granted `firebaseUser.uid` in patientAccess/{owner}_{grantee}.
        const connToMe = await getConnectionRecord(med.patientId, firebaseUser.uid).catch(
          () => null
        );
        if (connToMe?.accessStatus === 'active') {
          const perms = sanitizePermissions(connToMe.permissions);
          if (
            perms.viewMedicines ||
            perms.viewMedicineSchedules ||
            perms.viewReminderStatuses ||
            perms.viewReminderHistory ||
            perms.viewAdherenceStats ||
            perms.viewPrescriptions ||
            perms.viewRefillInfo ||
            perms.editMedicines ||
            perms.recordReminders
          ) {
            allowView = true;
          }
          if (perms.editMedicines) allowEdit = true;
          if (perms.managePrescriptions) allowRx = true;
          if (perms.viewReminderHistory || perms.viewMedicines || perms.editMedicines) {
            allowHistory = true;
          }
        }
      }

      if (!allowView) {
        setError('Access denied: you do not have granted permission to view this medicine record.');
        setMedicine(null);
        return;
      }

      setMedicine(med);
      setCanManage(allowEdit);
      setCanManagePrescriptions(allowRx);

      const [pat, schList, logs] = await Promise.all([
        getPatientById(med.patientId).catch(() => null),
        fetchSchedulesForMedicine(med.docId || med.medicineId).catch(() => []),
        allowHistory
          ? fetchAuditLogsForMedicine(med.docId || med.medicineId).catch(() => [])
          : Promise.resolve([]),
      ]);

      setPatient(pat);
      setSchedules(schList);
      setAuditLogs(logs);
    } catch (err) {
      setError(
        err.code === 'permission-denied'
          ? 'Access denied: you do not have granted permission to view this medicine record.'
          : err.message || 'Unable to load medicine details.'
      );
      setMedicine(null);
    } finally {
      setLoading(false);
    }
  }, [medicineId, firebaseUser]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleEditMedicine = async (formValues) => {
    setModalError('');
    setNotice('');
    setBusy(true);
    try {
      const updated = await updateMedicineRecord({
        existingMedicine: medicine,
        formValues,
        updatedBy: firebaseUser.uid,
        canManagePrescriptions,
      });

      if (formValues.administrationTimes?.length > 0 && updated.status === 'active') {
        const existingActive = schedules.find((s) => s.status === 'active');
        const schedulePayload = {
          frequency: formValues.frequency || updated.frequency,
          customFrequency: formValues.customFrequency ?? updated.customFrequency ?? '',
          scheduledTimes: formValues.administrationTimes,
          daysOfWeek: existingActive?.daysOfWeek || [],
          startDate: formValues.startDate || updated.startDate,
          endDate: formValues.endDate ?? updated.endDate ?? '',
          dosageInstructions: formValues.dosageInstructions || updated.dosageInstructions,
          timezone:
            existingActive?.timezone ||
            Intl.DateTimeFormat().resolvedOptions().timeZone ||
            'UTC',
          instructions: formValues.specialInstructions ?? updated.specialInstructions ?? '',
          requiresPharmacistReview: Boolean(formValues.requiresPharmacistReview),
        };
        if (existingActive) {
          const updatedSch = await updateMedicineSchedule({
            existingSchedule: existingActive,
            medicine: updated,
            formValues: schedulePayload,
            existingSchedules: schedules,
            updatedBy: firebaseUser.uid,
          });
          setSchedules((prev) =>
            prev.map((s) => (s.scheduleId === updatedSch.scheduleId ? updatedSch : s))
          );
        } else {
          const createdSch = await createMedicineSchedule({
            medicine: updated,
            formValues: schedulePayload,
            existingSchedules: schedules,
            createdBy: firebaseUser.uid,
          });
          setSchedules((prev) => [...prev, createdSch]);
        }
      }

      setMedicine(updated);
      setEditOpen(false);
      setNotice('Medicine details and reminder times updated.');
      fetchAuditLogsForMedicine(updated.docId || updated.medicineId)
        .then(setAuditLogs)
        .catch(() => {});
    } catch (err) {
      setModalError(err.message || 'Could not update medicine.');
    } finally {
      setBusy(false);
    }
  };

  const handleScheduleSubmit = async (formValues) => {
    if (!scheduleModal || !medicine) return;
    setModalError('');
    setNotice('');
    setBusy(true);
    try {
      if (scheduleModal.mode === 'add') {
        const created = await createMedicineSchedule({
          medicine,
          formValues,
          existingSchedules: schedules,
          createdBy: firebaseUser.uid,
        });
        setSchedules((prev) => [...prev, created]);
        setNotice(`Schedule ${created.scheduleId} created successfully.`);
      } else {
        const updated = await updateMedicineSchedule({
          existingSchedule: scheduleModal.schedule,
          medicine,
          formValues,
          existingSchedules: schedules,
          updatedBy: firebaseUser.uid,
        });
        const sid = updated.docId || updated.scheduleId;
        setSchedules((prev) => prev.map((s) => ((s.docId || s.scheduleId) === sid ? updated : s)));
        setNotice(`Schedule ${sid} updated successfully.`);
      }
      setScheduleModal(null);
      fetchAuditLogsForMedicine(medicine.docId || medicine.medicineId)
        .then(setAuditLogs)
        .catch(() => {});
    } catch (err) {
      setModalError(err.message || 'Could not save schedule.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleScheduleStatus = async (schedule, nextStatus) => {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const updated = await updateScheduleStatus({
        existingSchedule: schedule,
        medicineName: medicine?.medicineName,
        status: nextStatus,
        updatedBy: firebaseUser.uid,
      });
      const sid = updated.docId || updated.scheduleId;
      setSchedules((prev) => prev.map((s) => ((s.docId || s.scheduleId) === sid ? updated : s)));
      setNotice(`Schedule ${sid} marked as ${nextStatus}.`);
      fetchAuditLogsForMedicine(medicine.docId || medicine.medicineId)
        .then(setAuditLogs)
        .catch(() => {});
    } catch (err) {
      setError(err.message || 'Could not update schedule status.');
    } finally {
      setBusy(false);
    }
  };

  const handleMedicineStatusConfirm = async () => {
    if (!statusModal || !medicine) return;
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const updated = await updateMedicineStatus({
        existingMedicine: medicine,
        status: statusModal,
        reason: statusReason,
        updatedBy: firebaseUser.uid,
      });
      setMedicine(updated);
      setStatusModal(null);
      setStatusReason('');
      setNotice(`Medicine marked as ${statusModal}. Active schedules were closed and history preserved.`);
      await loadAll();
    } catch (err) {
      setError(err.message || 'Failed to update medicine status.');
      setStatusModal(null);
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <LoadingScreen message="Loading medicine details and schedules..." />;
  }

  return (
    <div className="container">
      <div className="mb-2">
        <Link to="/medicines" className="btn btn-secondary btn-sm">
          <ArrowLeft size={16} />
          <span>Back to Medicines</span>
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

      {medicine && (
        <MedicineDetailsView
          medicine={medicine}
          patient={patient}
          schedules={schedules}
          prescriptionMedicines={[]}
          auditLogs={auditLogs}
          canManage={canManage}
          onEditMedicine={() => {
            setModalError('');
            setEditOpen(true);
          }}
          onAddSchedule={() => {
            setModalError('');
            setScheduleModal({ mode: 'add', schedule: null });
          }}
          onEditSchedule={(sch) => {
            setModalError('');
            setScheduleModal({ mode: 'edit', schedule: sch });
          }}
          onToggleScheduleStatus={handleToggleScheduleStatus}
          onMarkCompleted={() => {
            setStatusReason('');
            setStatusModal('completed');
          }}
          onDiscontinue={() => {
            setStatusReason('');
            setStatusModal('discontinued');
          }}
        />
      )}

      <Modal
        open={editOpen}
        title={`Edit Medicine · ${medicine?.medicineId || ''}`}
        onClose={() => !busy && setEditOpen(false)}
        wide
      >
        {medicine && (
          <MedicineForm
            initialMedicine={medicine}
            canManagePrescriptions={canManagePrescriptions}
            onSubmit={handleEditMedicine}
            onCancel={() => setEditOpen(false)}
            submitting={busy}
            serverError={modalError}
          />
        )}
      </Modal>

      <Modal
        open={Boolean(scheduleModal)}
        title={
          scheduleModal?.mode === 'edit'
            ? `Update Schedule · ${scheduleModal.schedule?.scheduleId || ''}`
            : 'Add Medicine Schedule'
        }
        onClose={() => !busy && setScheduleModal(null)}
        wide
      >
        {scheduleModal && medicine && (
          <MedicineScheduleForm
            medicine={medicine}
            initialSchedule={scheduleModal.schedule}
            onSubmit={handleScheduleSubmit}
            onCancel={() => setScheduleModal(null)}
            submitting={busy}
            serverError={modalError}
          />
        )}
      </Modal>

      <Modal
        open={Boolean(statusModal)}
        title={statusModal === 'completed' ? 'Mark Medicine Completed' : 'Discontinue Medicine'}
        onClose={() => !busy && setStatusModal(null)}
      >
        <div className="form-stack">
          <AlertBanner type={statusModal === 'completed' ? 'info' : 'warning'}>
            {statusModal === 'completed'
              ? 'This marks the prescribed course as Completed and closes active schedules while preserving full medical history.'
              : 'This discontinues the medicine and stops all active schedules immediately while preserving audit and clinical history.'}
          </AlertBanner>
          <div className="form-field">
            <label htmlFor="detail-status-reason" className="form-label">
              Note / Reason (Optional)
            </label>
            <input
              id="detail-status-reason"
              type="text"
              className="input"
              value={statusReason}
              onChange={(e) => setStatusReason(e.target.value)}
              placeholder="Document prescriber instruction or completion note"
            />
          </div>
          <div className="form-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setStatusModal(null)}
              disabled={busy}
            >
              Cancel
            </button>
            <button
              type="button"
              className={`btn ${statusModal === 'completed' ? 'btn-primary' : 'btn-danger'}`}
              onClick={handleMedicineStatusConfirm}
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
