import {
  Building2,
  CalendarClock,
  Check,
  Clock,
  Copy,
  History,
  PhoneCall,
  Pill,
  Plus,
  ShieldAlert,
  ShieldCheck,
  User,
} from 'lucide-react';
import { useState } from 'react';
import {
  buildUpcomingScheduleList,
  formatTime12Hour,
} from '../../utils/medicineValidation';
import { StatusBadge } from '../common/StatusBadge';
import { MedicineCard } from '../medicines/MedicineCard';
import {
  formatDateValue,
  formatGenderLabel,
  parseLegacyEmergencyContact,
} from '../../utils/patientValidation';

export function PatientDetails({
  patient,
  assignedPharmacist = null,
  assignments = [],
  pharmacistMap = {},
  accessInfo = null,
  medicines = [],
  schedules = [],
  canManageMedicines = false,
  onAddMedicine = null,
  onViewMedicine = null,
  headerActions = null,
}) {
  const [copiedId, setCopiedId] = useState(false);

  if (!patient) return null;

  const ec = parseLegacyEmergencyContact(patient.emergencyContact);
  const emergencyAllowed = !accessInfo || accessInfo.permissions?.viewEmergencyContact !== false;
  const pharmacistAllowed =
    !accessInfo || accessInfo.permissions?.viewAssignedPharmacist !== false;
  const medicinesAllowed = !accessInfo || accessInfo.permissions?.viewMedicines !== false;

  const initials = (patient.fullName || 'P')
    .split(' ')
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const handleCopyPatientId = async () => {
    try {
      await navigator.clipboard.writeText(patient.patientId || '');
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 2000);
    } catch {
      // Clipboard may be unavailable
    }
  };

  const activeMedicines = medicines.filter((m) => m.status === 'active');
  const historicalMedicines = medicines.filter(
    (m) => m.status === 'completed' || m.status === 'discontinued'
  );
  const medicineMap = {};
  for (const m of medicines) {
    medicineMap[m.docId || m.medicineId] = m;
    if (m.medicineId) medicineMap[m.medicineId] = m;
  }
  const upcomingSchedules = buildUpcomingScheduleList(schedules, medicineMap, {
    [patient.docId || patient.patientId]: patient,
    [patient.patientId]: patient,
  });

  return (
    <div className="form-stack" style={{ gap: '1.25rem' }}>
      <div className="hero-banner" style={{ marginBottom: 0 }}>
        <div className="flex-row">
          {patient.profileImage ? (
            <img src={patient.profileImage} alt={patient.fullName} className="avatar" />
          ) : (
            <div className="avatar" aria-hidden="true">
              {initials}
            </div>
          )}
          <div>
            <div className="flex-row" style={{ gap: '0.5rem' }}>
              <h1 style={{ margin: 0, fontSize: '1.45rem' }}>{patient.fullName}</h1>
              <StatusBadge status={patient.status || 'active'} />
              {accessInfo?.accessStatus && <StatusBadge status={accessInfo.accessStatus} />}
            </div>
            <div className="flex-row text-muted text-sm mt-1" style={{ gap: '0.5rem' }}>
              <span>
                Patient ID: <strong>{patient.patientId}</strong>
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ minHeight: 28, padding: '0.15rem 0.55rem', fontSize: '0.78rem' }}
                onClick={handleCopyPatientId}
              >
                {copiedId ? <Check size={13} /> : <Copy size={13} />}
                <span>{copiedId ? 'Copied' : 'Copy ID'}</span>
              </button>
            </div>
          </div>
        </div>

        {headerActions && <div className="flex-row">{headerActions}</div>}
      </div>

      <div className="dashboard-grid" style={{ alignItems: 'start' }}>
        {/* Section A: Personal Information */}
        <section className="card">
          <div className="flex-row mb-2">
            <User size={20} color="var(--primary)" />
            <h2 style={{ margin: 0, fontSize: '1.12rem' }}>A. Personal Information</h2>
          </div>

          <ul className="info-list">
            <li className="info-row">
              <span className="info-key">Full Name</span>
              <span className="info-val">{patient.fullName || '—'}</span>
            </li>
            <li className="info-row">
              <span className="info-key">Patient ID</span>
              <span className="info-val">
                <code>{patient.patientId || '—'}</code>
              </span>
            </li>
            <li className="info-row">
              <span className="info-key">Date of Birth</span>
              <span className="info-val">{patient.dateOfBirth || 'Not provided'}</span>
            </li>
            <li className="info-row">
              <span className="info-key">Gender</span>
              <span className="info-val">{formatGenderLabel(patient.gender)}</span>
            </li>
            <li className="info-row">
              <span className="info-key">Phone Number</span>
              <span className="info-val">{patient.phoneNumber || '—'}</span>
            </li>
            <li className="info-row">
              <span className="info-key">Email Address</span>
              <span className="info-val">{patient.email || 'Not provided'}</span>
            </li>
            <li className="info-row">
              <span className="info-key">Residential Address</span>
              <span className="info-val">{patient.address || 'Not provided'}</span>
            </li>
          </ul>
        </section>

        {/* Section B: Emergency Information */}
        <section className="card">
          <div className="flex-row mb-2">
            <ShieldAlert size={20} color="var(--danger)" />
            <h2 style={{ margin: 0, fontSize: '1.12rem' }}>B. Emergency Information</h2>
          </div>

          {!emergencyAllowed ? (
            <div className="section-subcard text-muted text-sm">
              Emergency contact details are hidden according to the patient&apos;s family access
              permissions.
            </div>
          ) : (
            <ul className="info-list">
              <li className="info-row">
                <span className="info-key">Emergency Contact</span>
                <span className="info-val">{ec.name || 'Not set'}</span>
              </li>
              <li className="info-row">
                <span className="info-key">Contact Number</span>
                <span className="info-val">
                  {ec.phoneNumber ? (
                    <span className="flex-row" style={{ gap: '0.35rem', justifyContent: 'flex-end' }}>
                      <PhoneCall size={14} />
                      {ec.phoneNumber}
                    </span>
                  ) : (
                    'Not set'
                  )}
                </span>
              </li>
              <li className="info-row">
                <span className="info-key">Relationship</span>
                <span className="info-val">{ec.relationship || 'Not set'}</span>
              </li>
            </ul>
          )}
        </section>

        {/* Section C: Assigned Pharmacist */}
        <section className="card">
          <div className="flex-row mb-2">
            <Building2 size={20} color="var(--primary)" />
            <h2 style={{ margin: 0, fontSize: '1.12rem' }}>C. Assigned Pharmacist</h2>
          </div>

          {!pharmacistAllowed ? (
            <div className="section-subcard text-muted text-sm">
              Assigned pharmacist details are hidden according to the patient&apos;s family access
              permissions.
            </div>
          ) : assignedPharmacist ? (
            <ul className="info-list">
              <li className="info-row">
                <span className="info-key">Pharmacist Name</span>
                <span className="info-val">{assignedPharmacist.fullName}</span>
              </li>
              <li className="info-row">
                <span className="info-key">Pharmacy Name</span>
                <span className="info-val">{assignedPharmacist.pharmacyName || '—'}</span>
              </li>
              <li className="info-row">
                <span className="info-key">Contact Phone</span>
                <span className="info-val">{assignedPharmacist.phoneNumber || '—'}</span>
              </li>
              <li className="info-row">
                <span className="info-key">Contact Email</span>
                <span className="info-val">{assignedPharmacist.email || '—'}</span>
              </li>
              {assignedPharmacist.pharmacyAddress && (
                <li className="info-row">
                  <span className="info-key">Pharmacy Address</span>
                  <span className="info-val">{assignedPharmacist.pharmacyAddress}</span>
                </li>
              )}
            </ul>
          ) : (
            <div className="section-subcard text-muted text-sm">
              No pharmacist is currently assigned to this patient profile.
            </div>
          )}

          {assignments.length > 0 && (
            <div className="mt-2">
              <strong className="text-sm">Assignment History ({assignments.length})</strong>
              <ul className="info-list mt-1">
                {assignments.slice(0, 5).map((item) => {
                  const ph = pharmacistMap[item.pharmacistId];
                  const activeMedicines = medicines.filter((m) => m.status === 'active');
  const historicalMedicines = medicines.filter(
    (m) => m.status === 'completed' || m.status === 'discontinued'
  );
  const medicineMap = {};
  for (const m of medicines) {
    medicineMap[m.docId || m.medicineId] = m;
    if (m.medicineId) medicineMap[m.medicineId] = m;
  }
  const upcomingSchedules = buildUpcomingScheduleList(schedules, medicineMap, {
    [patient.docId || patient.patientId]: patient,
    [patient.patientId]: patient,
  });

  return (
                    <li key={item.id || item.assignmentId} className="info-row text-sm">
                      <div>
                        <strong>{ph?.fullName || item.pharmacistId}</strong>
                        <div className="text-muted" style={{ fontSize: '0.78rem' }}>
                          {item.reason || 'Assigned'} · {formatDateValue(item.assignedAt)}
                        </div>
                      </div>
                      <StatusBadge status={item.status || 'active'} />
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </section>

        {/* Section D: Account Information */}
        <section className="card">
          <div className="flex-row mb-2">
            <ShieldCheck size={20} color="var(--primary)" />
            <h2 style={{ margin: 0, fontSize: '1.12rem' }}>D. Account Information</h2>
          </div>

          <ul className="info-list">
            <li className="info-row">
              <span className="info-key">Account Status</span>
              <span className="info-val">
                <StatusBadge status={patient.status || 'active'} />
              </span>
            </li>
            <li className="info-row">
              <span className="info-key">Registration Date</span>
              <span className="info-val">{formatDateValue(patient.createdAt, true)}</span>
            </li>
            <li className="info-row">
              <span className="info-key">Last Updated</span>
              <span className="info-val">{formatDateValue(patient.updatedAt, true)}</span>
            </li>
            {patient.statusUpdatedAt && (
              <li className="info-row">
                <span className="info-key">Last Status Change</span>
                <span className="info-val">{formatDateValue(patient.statusUpdatedAt, true)}</span>
              </li>
            )}
          </ul>
        </section>
      </div>

      {/* Section E: Medicine Overview (Live Category 3 Integration) */}
      <section className="card form-stack">
        <div className="flex-between">
          <div className="flex-row">
            <Pill size={20} color="var(--primary)" />
            <h2 style={{ margin: 0, fontSize: '1.12rem' }}>E. Medicine Overview</h2>
            <span className="badge badge-neutral">{medicines.length}</span>
          </div>
          {canManageMedicines && onAddMedicine ? (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={onAddMedicine}
            >
              <Plus size={15} />
              <span>Add Medicine</span>
            </button>
          ) : (
            <span className="badge badge-info">Read-Only Medication Summary</span>
          )}
        </div>

        {!medicinesAllowed ? (
          <div className="section-subcard text-muted text-sm">
            Medicine records and schedules are hidden according to the patient&apos;s family access
            permissions.
          </div>
        ) : (
        <div className="medicine-placeholder-grid" style={{ alignItems: 'start' }}>
          <div className="form-stack">
            <div className="flex-row">
              <Pill size={17} color="var(--primary)" />
              <strong>Current Medicines ({activeMedicines.length})</strong>
            </div>
            {activeMedicines.length === 0 ? (
              <div className="section-subcard text-muted text-sm">
                No active medicines recorded for this patient yet.
              </div>
            ) : (
              activeMedicines.map((med) => (
                <MedicineCard
                  key={med.docId || med.medicineId}
                  medicine={med}
                  schedules={schedules.filter(
                    (s) => s.medicineId === (med.docId || med.medicineId)
                  )}
                  onView={canManageMedicines && onViewMedicine ? onViewMedicine : null}
                />
              ))
            )}
          </div>

          <div className="form-stack">
            <div className="flex-row">
              <CalendarClock size={17} color="var(--secondary)" />
              <strong>Upcoming Schedules ({upcomingSchedules.length})</strong>
            </div>
            {upcomingSchedules.length === 0 ? (
              <div className="section-subcard text-muted text-sm">
                No active upcoming medicine schedules configured yet.
              </div>
            ) : (
              <ul className="activity-list">
                {upcomingSchedules.slice(0, 8).map((item) => (
                  <li key={item.key} className="activity-item">
                    <div>
                      <strong>{item.medicineName}</strong>
                      <div className="text-muted text-sm">
                        {item.dosageInstructions} · {item.scheduledDate} ({item.timezone})
                      </div>
                    </div>
                    <span className="time-chip">
                      <Clock size={12} /> {formatTime12Hour(item.scheduledTime)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="form-stack">
            <div className="flex-row">
              <History size={17} color="var(--success)" />
              <strong>Medicine History ({historicalMedicines.length})</strong>
            </div>
            {historicalMedicines.length === 0 ? (
              <div className="section-subcard text-muted text-sm">
                Completed and discontinued medicines remain preserved here for clinical history.
              </div>
            ) : (
              historicalMedicines.map((med) => (
                <MedicineCard
                  key={med.docId || med.medicineId}
                  medicine={med}
                  onView={canManageMedicines && onViewMedicine ? onViewMedicine : null}
                />
              ))
            )}
          </div>
        </div>
        )}
      </section>
    </div>
  );
}
