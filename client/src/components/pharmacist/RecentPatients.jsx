import { Eye, Phone, Pill, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import { StatusBadge } from '../common/StatusBadge';

export function RecentPatients({ patients = [], activeMedicineCounts = {}, maxItems = 5 }) {
  const visible = patients.slice(0, maxItems);

  return (
    <section className="card">
      <div className="card-top">
        <div className="card-top-title">
          <Users size={19} color="var(--primary)" />
          <h2>Recent Patients</h2>
        </div>
        <Link to="/pharmacist/patients" className="btn btn-ghost btn-xs">
          View All
        </Link>
      </div>

      <div className="card-body">

      {visible.length === 0 ? (
        <div className="section-subcard text-muted text-sm">
          No assigned patients yet. Add a patient below to begin managing medicines and schedules.
        </div>
      ) : (
        <ul className="activity-list">
          {visible.map((patient) => {
            const docId = patient.docId || patient.patientId;
            const medCount = activeMedicineCounts[docId] ?? activeMedicineCounts[patient.patientId] ?? 0;
            const initials = (patient.fullName || 'P')
              .split(' ')
              .map((n) => n[0])
              .join('')
              .slice(0, 2)
              .toUpperCase();

            return (
              <li key={docId} className="activity-item" style={{ alignItems: 'center' }}>
                <div className="flex-row" style={{ gap: '0.65rem' }}>
                  {patient.profileImage ? (
                    <img
                      src={patient.profileImage}
                      alt={patient.fullName}
                      className="avatar avatar-sm"
                    />
                  ) : (
                    <div className="avatar avatar-sm" aria-hidden="true">
                      {initials}
                    </div>
                  )}
                  <div>
                    <div className="flex-row" style={{ gap: '0.4rem' }}>
                      <strong>{patient.fullName}</strong>
                      <StatusBadge status={patient.status || 'active'} />
                    </div>
                    <div className="text-muted text-sm flex-row" style={{ gap: '0.6rem' }}>
                      <code>{patient.patientId}</code>
                      <span className="flex-row" style={{ gap: '0.25rem' }}>
                        <Phone size={13} /> {patient.phoneNumber || '—'}
                      </span>
                      <span className="flex-row" style={{ gap: '0.25rem' }}>
                        <Pill size={13} /> {medCount} active {medCount === 1 ? 'medicine' : 'medicines'}
                      </span>
                    </div>
                  </div>
                </div>

                <Link
                  to={`/pharmacist/patients/${docId}`}
                  className="btn btn-secondary btn-sm"
                  aria-label={`View Patient ${patient.fullName}`}
                >
                  <Eye size={15} />
                  <span>View Patient</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      </div>
    </section>
  );
}
