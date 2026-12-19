import {
  Ban,
  CalendarClock,
  CheckCircle2,
  Clock,
  Edit3,
  FileText,
  History,
  Pause,
  Pill,
  Play,
  Plus,
  User,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { StatusBadge } from '../common/StatusBadge';
import {
  AUDIT_ACTION_LABELS,
  formatFrequencyLabel,
  formatTime12Hour,
  isMedicineReviewDue,
} from '../../utils/medicineValidation';
import { formatDateValue } from '../../utils/patientValidation';

export function MedicineDetailsView({
  medicine,
  patient = null,
  schedules = [],
  prescriptionMedicines = [],
  auditLogs = [],
  canManage = false,
  onEditMedicine = null,
  onAddSchedule = null,
  onEditSchedule = null,
  onToggleScheduleStatus = null,
  onMarkCompleted = null,
  onDiscontinue = null,
}) {
  if (!medicine) return null;

  const isActive = medicine.status === 'active';
  const activeSchedules = schedules.filter((s) => s.status === 'active' || s.status === 'paused');
  const previousSchedules = schedules.filter(
    (s) => s.status === 'completed' || s.status === 'discontinued'
  );
  const rxInfo = medicine.prescribingInformation || {};

  return (
    <div className="form-stack" style={{ gap: '1.25rem' }}>
      {/* Header Banner */}
      <div className="hero-banner" style={{ marginBottom: 0 }}>
        <div>
          <div className="flex-row" style={{ gap: '0.5rem' }}>
            <Pill size={24} color="var(--primary)" />
            <h1 style={{ margin: 0, fontSize: '1.45rem' }}>
              {medicine.medicineName} ({medicine.strength})
            </h1>
            <StatusBadge status={medicine.status || 'active'} />
          </div>
          <p className="text-muted text-sm" style={{ margin: '0.25rem 0 0' }}>
            Medicine ID: <code>{medicine.medicineId}</code>
            {medicine.genericName ? ` · Generic: ${medicine.genericName}` : ''}
          </p>
        </div>

        {canManage && (
          <div className="flex-row">
            {onEditMedicine && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={onEditMedicine}>
                <Edit3 size={16} />
                <span>Edit Medicine</span>
              </button>
            )}
            {isActive && onAddSchedule && (
              <button type="button" className="btn btn-primary btn-sm" onClick={onAddSchedule}>
                <Plus size={16} />
                <span>Add Schedule</span>
              </button>
            )}
            {isActive && onMarkCompleted && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={onMarkCompleted}>
                <CheckCircle2 size={16} />
                <span>Mark Completed</span>
              </button>
            )}
            {isActive && onDiscontinue && (
              <button
                type="button"
                className="btn btn-danger-outline btn-sm"
                onClick={onDiscontinue}
              >
                <Ban size={16} />
                <span>Discontinue</span>
              </button>
            )}
          </div>
        )}
      </div>

      <div className="dashboard-grid" style={{ alignItems: 'start' }}>
        {/* Basic Information */}
        <section className="card">
          <div className="flex-row mb-2">
            <Pill size={20} color="var(--primary)" />
            <h2 style={{ margin: 0, fontSize: '1.12rem' }}>Basic Information</h2>
          </div>

          <ul className="info-list">
            <li className="info-row">
              <span className="info-key">Medicine Name</span>
              <span className="info-val">{medicine.medicineName}</span>
            </li>
            <li className="info-row">
              <span className="info-key">Generic Name</span>
              <span className="info-val">{medicine.genericName || 'Not specified'}</span>
            </li>
            <li className="info-row">
              <span className="info-key">Strength</span>
              <span className="info-val">{medicine.strength}</span>
            </li>
            <li className="info-row">
              <span className="info-key">Dosage Instructions</span>
              <span className="info-val">{medicine.dosageInstructions}</span>
            </li>
            <li className="info-row">
              <span className="info-key">Administration Route</span>
              <span className="info-val">{medicine.administrationRoute}</span>
            </li>
            <li className="info-row">
              <span className="info-key">Prescribed Frequency</span>
              <span className="info-val">{formatFrequencyLabel(medicine)}</span>
            </li>
            {medicine.administrationTimes?.length > 0 && (
              <li className="info-row">
                <span className="info-key">Reminder Times</span>
                <span className="info-val">
                  <span className="med-time-highlight-row" style={{ marginTop: 0 }}>
                    {medicine.administrationTimes.map((t) => (
                      <span key={t} className="med-time-highlight-chip">
                        <Clock size={13} aria-hidden="true" />
                        <span>{formatTime12Hour(t)}</span>
                      </span>
                    ))}
                  </span>
                </span>
              </li>
            )}
            <li className="info-row">
              <span className="info-key">Pharmacist Review Hold</span>
              <span className="info-val">
                {isMedicineReviewDue(medicine, schedules) ? (
                  <span className="badge badge-warning">End Date Passed — Review Required</span>
                ) : medicine.requiresPharmacistReview ? (
                  <span className="badge badge-info">Review required at end date</span>
                ) : (
                  'Auto-completes after end date'
                )}
              </span>
            </li>
            <li className="info-row">
              <span className="info-key">Treatment Period</span>
              <span className="info-val">
                {medicine.startDate}
                {medicine.endDate ? ` to ${medicine.endDate}` : ' (Ongoing)'}
              </span>
            </li>
            {medicine.description && (
              <li className="info-row">
                <span className="info-key">Description</span>
                <span className="info-val">{medicine.description}</span>
              </li>
            )}
            {medicine.specialInstructions && (
              <li className="info-row">
                <span className="info-key">Special Instructions</span>
                <span className="info-val">{medicine.specialInstructions}</span>
              </li>
            )}
          </ul>
        </section>

        {/* Patient Information */}
        <section className="card">
          <div className="flex-row mb-2">
            <User size={20} color="var(--primary)" />
            <h2 style={{ margin: 0, fontSize: '1.12rem' }}>Patient Information</h2>
          </div>

          {patient ? (
            <ul className="info-list">
              <li className="info-row">
                <span className="info-key">Patient Name</span>
                <span className="info-val">{patient.fullName}</span>
              </li>
              <li className="info-row">
                <span className="info-key">Patient ID</span>
                <span className="info-val">
                  <code>{patient.patientId}</code>
                </span>
              </li>
              <li className="info-row">
                <span className="info-key">Contact Phone</span>
                <span className="info-val">{patient.phoneNumber || '—'}</span>
              </li>
              <li className="info-row">
                <span className="info-key">Email</span>
                <span className="info-val">{patient.email || 'Not provided'}</span>
              </li>
              <li className="info-row">
                <span className="info-key">Patient Status</span>
                <span className="info-val">
                  <StatusBadge status={patient.status || 'active'} />
                </span>
              </li>
            </ul>
          ) : (
            <div className="section-subcard text-muted text-sm">
              Associated Patient ID: <code>{medicine.patientId}</code>
            </div>
          )}
        </section>

        {/* Prescription Information (Category 10 Integration) */}
        <section className="card">
          <div className="flex-between mb-2">
            <div className="flex-row">
              <FileText size={20} color="var(--primary)" />
              <h2 style={{ margin: 0, fontSize: '1.12rem' }}>Prescription Information</h2>
            </div>
            <span className="badge badge-info">Category 10 Ready</span>
          </div>

          <ul className="info-list">
            <li className="info-row">
              <span className="info-key">Prescription Reference</span>
              <span className="info-val">
                {medicine.prescriptionId ? <code>{medicine.prescriptionId}</code> : 'Not linked'}
              </span>
            </li>
            <li className="info-row">
              <span className="info-key">Prescribing Clinician</span>
              <span className="info-val">{rxInfo.prescriberName || 'Not specified'}</span>
            </li>
            <li className="info-row">
              <span className="info-key">Clinic / Facility</span>
              <span className="info-val">{rxInfo.clinicName || 'Not specified'}</span>
            </li>
            <li className="info-row">
              <span className="info-key">Prescription Date</span>
              <span className="info-val">{rxInfo.prescriptionDate || 'Not specified'}</span>
            </li>
            <li className="info-row">
              <span className="info-key">Pharmacist Verified</span>
              <span className="info-val">
                <StatusBadge status={rxInfo.verifiedByPharmacist ? 'verified' : 'pending'} />
              </span>
            </li>
            {rxInfo.notes && (
              <li className="info-row">
                <span className="info-key">Prescribing Notes</span>
                <span className="info-val">{rxInfo.notes}</span>
              </li>
            )}
          </ul>

          {prescriptionMedicines.length > 1 && (
            <div className="section-subcard mt-2 text-sm">
              <strong>
                Other Medicines on Prescription {medicine.prescriptionId} (
                {prescriptionMedicines.length - 1}):
              </strong>
              <ul className="info-list mt-1">
                {prescriptionMedicines
                  .filter((m) => (m.docId || m.medicineId) !== (medicine.docId || medicine.medicineId))
                  .map((m) => (
                    <li key={m.docId || m.medicineId} className="info-row">
                      <Link to={`/medicines/${m.docId || m.medicineId}`}>
                        {m.medicineName} ({m.strength})
                      </Link>
                      <StatusBadge status={m.status} />
                    </li>
                  ))}
              </ul>
            </div>
          )}
        </section>

        {/* Record Metadata */}
        <section className="card">
          <div className="flex-row mb-2">
            <History size={20} color="var(--primary)" />
            <h2 style={{ margin: 0, fontSize: '1.12rem' }}>Record &amp; Status History</h2>
          </div>

          <ul className="info-list">
            <li className="info-row">
              <span className="info-key">Current Status</span>
              <span className="info-val">
                <StatusBadge status={medicine.status || 'active'} />
              </span>
            </li>
            <li className="info-row">
              <span className="info-key">Created Date</span>
              <span className="info-val">{formatDateValue(medicine.createdAt, true)}</span>
            </li>
            <li className="info-row">
              <span className="info-key">Last Updated</span>
              <span className="info-val">{formatDateValue(medicine.updatedAt, true)}</span>
            </li>
            {medicine.discontinuedReason && (
              <li className="info-row">
                <span className="info-key">Discontinuation Reason</span>
                <span className="info-val">{medicine.discontinuedReason}</span>
              </li>
            )}
          </ul>
        </section>
      </div>

      {/* Schedule Information Section */}
      <section className="card form-stack">
        <div className="flex-between">
          <div className="flex-row">
            <CalendarClock size={20} color="var(--primary)" />
            <h2 style={{ margin: 0, fontSize: '1.15rem' }}>
              Schedule Information ({schedules.length})
            </h2>
          </div>
          {canManage && isActive && onAddSchedule && (
            <button type="button" className="btn btn-primary btn-sm" onClick={onAddSchedule}>
              <Plus size={16} />
              <span>Add Schedule</span>
            </button>
          )}
        </div>

        {activeSchedules.length === 0 ? (
          <div className="section-subcard text-muted text-sm">
            No active schedules configured for this medicine yet.
            {canManage && isActive
              ? ' Click "Add Schedule" to configure verified reminder times.'
              : ''}
          </div>
        ) : (
          <div className="form-stack">
            {activeSchedules.map((sch) => (
              <div key={sch.docId || sch.scheduleId} className="section-subcard form-stack" style={{ gap: '0.6rem' }}>
                <div className="flex-between">
                  <div className="flex-row" style={{ gap: '0.5rem' }}>
                    <strong>{sch.frequency}</strong>
                    <StatusBadge status={sch.status} />
                    <span className="text-muted text-sm">
                      <code>{sch.scheduleId}</code> · {sch.timezone}
                    </span>
                  </div>

                  {canManage && (
                    <div className="flex-row" style={{ gap: '0.4rem' }}>
                      {onEditSchedule && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => onEditSchedule(sch)}
                        >
                          <Edit3 size={14} />
                          <span>Update</span>
                        </button>
                      )}
                      {onToggleScheduleStatus && sch.status === 'active' && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => onToggleScheduleStatus(sch, 'paused')}
                        >
                          <Pause size={14} />
                          <span>Pause</span>
                        </button>
                      )}
                      {onToggleScheduleStatus && sch.status === 'paused' && isActive && (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => onToggleScheduleStatus(sch, 'active')}
                        >
                          <Play size={14} />
                          <span>Resume</span>
                        </button>
                      )}
                      {onToggleScheduleStatus && (
                        <button
                          type="button"
                          className="btn btn-danger-outline btn-sm"
                          onClick={() => onToggleScheduleStatus(sch, 'discontinued')}
                        >
                          <Ban size={14} />
                          <span>Discontinue</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="time-chip-list">
                  {(sch.scheduledTimes || []).map((t) => (
                    <span key={t} className="time-chip">
                      <Clock size={12} /> {formatTime12Hour(t)} ({t})
                    </span>
                  ))}
                </div>

                <div className="text-muted text-sm">
                  Period: <strong>{sch.startDate}</strong>
                  {sch.endDate ? ` to ${sch.endDate}` : ' (Ongoing)'}
                  {sch.daysOfWeek?.length > 0 ? ` · Days: ${sch.daysOfWeek.join(', ')}` : ''}
                  {sch.instructions ? ` · ${sch.instructions}` : ''}
                </div>
              </div>
            ))}
          </div>
        )}

        {previousSchedules.length > 0 && (
          <div className="mt-1">
            <strong className="text-sm">Previous Schedules ({previousSchedules.length})</strong>
            <ul className="activity-list mt-1">
              {previousSchedules.map((sch) => (
                <li key={sch.docId || sch.scheduleId} className="activity-item text-sm">
                  <div>
                    <strong>{sch.frequency}</strong> · {(sch.scheduledTimes || []).join(', ')} ·{' '}
                    {sch.startDate}
                    {sch.endDate ? ` to ${sch.endDate}` : ''}
                  </div>
                  <StatusBadge status={sch.status} />
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Audit History for this Medicine */}
      {auditLogs.length > 0 && (
        <section className="card form-stack">
          <div className="flex-row">
            <History size={20} color="var(--primary)" />
            <h2 style={{ margin: 0, fontSize: '1.12rem' }}>
              Immutable Audit Log ({auditLogs.length})
            </h2>
          </div>

          <ul className="activity-list">
            {auditLogs.map((log) => (
              <li key={log.id || log.logId} className="activity-item">
                <div>
                  <strong>{log.summary || AUDIT_ACTION_LABELS[log.actionType]}</strong>
                  <div className="text-muted text-sm">
                    {AUDIT_ACTION_LABELS[log.actionType] || log.actionType} ·{' '}
                    {formatDateValue(log.timestamp, true)}
                  </div>
                </div>
                <span className="badge badge-neutral">Read-Only</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
