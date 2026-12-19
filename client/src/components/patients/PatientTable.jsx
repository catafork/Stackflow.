import { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Edit3,
  Eye,
  Power,
  PowerOff,
  Users,
} from 'lucide-react';
import { StatusBadge } from '../common/StatusBadge';
import { formatDateValue } from '../../utils/patientValidation';

export function PatientTable({
  patients = [],
  pharmacistMap = {},
  onView,
  onEdit,
  onToggleStatus,
  pageSize = 10,
  hasMoreRemote = false,
  loadingMoreRemote = false,
  onLoadMoreRemote = null,
  emptyTitle = 'No patients found',
  emptyDescription = 'Add a new patient record or adjust your search filters.',
  onClearFilters = null,
}) {
  const [page, setPage] = useState(1);

  const totalPages = Math.max(1, Math.ceil(patients.length / pageSize));
  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  if (patients.length === 0) {
    return (
      <div className="empty-state">
        <div
          style={{
            display: 'inline-flex',
            padding: '0.75rem',
            borderRadius: '50%',
            background: 'var(--primary-soft)',
            color: 'var(--primary)',
            marginBottom: '0.75rem',
          }}
        >
          <Users size={28} />
        </div>
        <h3 style={{ margin: '0 0 0.35rem' }}>{emptyTitle}</h3>
        <p className="text-muted text-sm" style={{ margin: '0 auto 1rem', maxWidth: 420 }}>
          {emptyDescription}
        </p>
        {onClearFilters && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClearFilters}>
            Clear Search & Filters
          </button>
        )}
      </div>
    );
  }

  const startIdx = (page - 1) * pageSize;
  const pageItems = patients.slice(startIdx, startIdx + pageSize);

  return (
    <div>
      <div className="table-scroll">
        <table className="data-table">
          <thead>
            <tr>
              <th>Patient ID</th>
              <th>Patient</th>
              <th>Phone Number</th>
              <th>Assigned Pharmacist</th>
              <th>Status</th>
              <th>Registration Date</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {pageItems.map((patient) => {
              const initials = (patient.fullName || 'P')
                .split(' ')
                .map((n) => n[0])
                .join('')
                .slice(0, 2)
                .toUpperCase();
              const pharm = pharmacistMap[patient.assignedPharmacistId];
              const isInactive = patient.status === 'inactive';

              return (
                <tr key={patient.docId || patient.patientId}>
                  <td>
                    <code style={{ fontWeight: 700, fontSize: '0.86rem' }}>
                      {patient.patientId}
                    </code>
                  </td>
                  <td>
                    <div className="patient-cell">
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
                        <div style={{ fontWeight: 700 }}>{patient.fullName}</div>
                        {patient.email && (
                          <div className="text-muted" style={{ fontSize: '0.8rem' }}>
                            {patient.email}
                          </div>
                        )}
                      </div>
                    </div>
                  </td>
                  <td>{patient.phoneNumber || '—'}</td>
                  <td>
                    {pharm ? (
                      <div>
                        <div style={{ fontWeight: 600 }}>{pharm.fullName}</div>
                        {pharm.pharmacyName && (
                          <div className="text-muted" style={{ fontSize: '0.78rem' }}>
                            {pharm.pharmacyName}
                          </div>
                        )}
                      </div>
                    ) : patient.assignedPharmacistId ? (
                      <code>{patient.assignedPharmacistId.slice(0, 10)}...</code>
                    ) : (
                      <span className="text-muted">Unassigned</span>
                    )}
                  </td>
                  <td>
                    <StatusBadge status={patient.status || 'active'} />
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }}>{formatDateValue(patient.createdAt)}</td>
                  <td>
                    <div className="table-actions">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => onView?.(patient)}
                        aria-label={`View ${patient.fullName}`}
                      >
                        <Eye size={15} />
                        <span>View</span>
                      </button>
                      {onEdit && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => onEdit(patient)}
                          aria-label={`Edit ${patient.fullName}`}
                        >
                          <Edit3 size={15} />
                          <span>Edit</span>
                        </button>
                      )}
                      {onToggleStatus && (
                        <button
                          type="button"
                          className={`btn btn-sm ${
                            isInactive ? 'btn-primary' : 'btn-danger-outline'
                          }`}
                          onClick={() => onToggleStatus(patient)}
                          aria-label={
                            isInactive
                              ? `Reactivate ${patient.fullName}`
                              : `Deactivate ${patient.fullName}`
                          }
                        >
                          {isInactive ? <Power size={15} /> : <PowerOff size={15} />}
                          <span>{isInactive ? 'Reactivate' : 'Deactivate'}</span>
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="pagination-bar">
        <span className="text-muted text-sm">
          Page <strong>{page}</strong> of <strong>{totalPages}</strong> · Showing{' '}
          {startIdx + 1}–{Math.min(startIdx + pageSize, patients.length)} of {patients.length}
        </span>

        <div className="flex-row" style={{ gap: '0.45rem' }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            <ChevronLeft size={16} />
            <span>Previous</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          >
            <span>Next</span>
            <ChevronRight size={16} />
          </button>

          {hasMoreRemote && onLoadMoreRemote && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={onLoadMoreRemote}
              disabled={loadingMoreRemote}
            >
              {loadingMoreRemote ? 'Loading...' : 'Load More Records'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
