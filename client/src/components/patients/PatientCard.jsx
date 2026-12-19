import { Building2, Eye, Phone, ShieldAlert } from 'lucide-react';
import { StatusBadge } from '../common/StatusBadge';
import { formatEmergencyContactText } from '../../utils/patientValidation';

export function PatientCard({
  patient,
  assignedPharmacist = null,
  accessStatus = null,
  relationship = '',
  onView = null,
  actionLabel = 'View Profile',
}) {
  const initials = (patient?.fullName || 'P')
    .split(' ')
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <article className="card form-stack" style={{ gap: '0.85rem' }}>
      <div className="flex-between" style={{ alignItems: 'flex-start' }}>
        <div className="flex-row">
          {patient?.profileImage ? (
            <img src={patient.profileImage} alt={patient.fullName} className="avatar" />
          ) : (
            <div className="avatar" aria-hidden="true">
              {initials}
            </div>
          )}
          <div>
            <h3 style={{ margin: 0, fontSize: '1.12rem' }}>{patient?.fullName || 'Patient'}</h3>
            <div className="text-muted text-sm">
              ID: <code>{patient?.patientId || '—'}</code>
              {relationship ? ` · ${relationship}` : ''}
            </div>
          </div>
        </div>

        <div className="flex-row" style={{ gap: '0.35rem' }}>
          <StatusBadge status={patient?.status || 'active'} />
          {accessStatus && <StatusBadge status={accessStatus} />}
        </div>
      </div>

      <ul className="info-list">
        <li className="info-row">
          <span className="info-key flex-row" style={{ gap: '0.35rem' }}>
            <Phone size={15} /> Phone
          </span>
          <span className="info-val">{patient?.phoneNumber || 'Not available'}</span>
        </li>

        <li className="info-row">
          <span className="info-key flex-row" style={{ gap: '0.35rem' }}>
            <ShieldAlert size={15} /> Emergency Contact
          </span>
          <span className="info-val">
            {patient?.emergencyContact
              ? formatEmergencyContactText(patient.emergencyContact)
              : 'Restricted by patient'}
          </span>
        </li>

        <li className="info-row">
          <span className="info-key flex-row" style={{ gap: '0.35rem' }}>
            <Building2 size={15} /> Assigned Pharmacist
          </span>
          <span className="info-val">
            {assignedPharmacist
              ? `${assignedPharmacist.fullName} (${assignedPharmacist.pharmacyName})`
              : patient?.assignedPharmacistId === null
                ? 'Not assigned / restricted'
                : 'Assigned'}
          </span>
        </li>
      </ul>

      {onView && (
        <div className="card-footer">
          <button type="button" className="btn btn-primary btn-sm" onClick={() => onView(patient)}>
            <Eye size={15} />
            <span>{actionLabel}</span>
          </button>
        </div>
      )}
    </article>
  );
}
