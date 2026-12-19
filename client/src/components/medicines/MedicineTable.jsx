import { memo, useEffect, useState } from 'react';
import {
  Ban,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Eye,
  Pill,
} from 'lucide-react';
import { StatusBadge } from '../common/StatusBadge';
import {
  formatFrequencyLabel,
  isMedicineReviewDue,
} from '../../utils/medicineValidation';
import { formatDateValue } from '../../utils/patientValidation';

export const MedicineTable = memo(function MedicineTable({
  medicines = [],
  schedules = [],
  patientMap = {},
  scheduleCountByMedicine = {},
  onView,
  onEdit,
  onComplete,
  onDiscontinue,
  pageSize = 10,
  hasMoreRemote = false,
  loadingMoreRemote = false,
  onLoadMoreRemote = null,
  emptyTitle = 'No medicines found',
  emptyDescription = 'Add a verified medicine record or adjust your search filters.',
  onClearFilters = null,
}) {
  const [page, setPage] = useState(1);
  const totalPages = Math.max(1, Math.ceil(medicines.length / pageSize));

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  if (medicines.length === 0) {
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
          <Pill size={28} />
        </div>
        <h3 style={{ margin: '0 0 0.35rem' }}>{emptyTitle}</h3>
        <p className="text-muted text-sm" style={{ margin: '0 auto 1rem', maxWidth: 440 }}>
          {emptyDescription}
        </p>
        {onClearFilters && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClearFilters}>
            Clear Search &amp; Filters
          </button>
        )}
      </div>
    );
  }

  const startIdx = (page - 1) * pageSize;
  const items = medicines.slice(startIdx, startIdx + pageSize);

  return (
    <div>
      <div className="table-scroll">
        <table className="data-table">
          <thead>
            <tr>
              <th>Medicine</th>
              <th>Patient</th>
              <th>Dosage &amp; Route</th>
              <th>Treatment Period</th>
              <th>Schedules</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {items.map((med) => {
              const medId = med.docId || med.medicineId;
              const patient = patientMap[med.patientId];
              const schCount = scheduleCountByMedicine[medId] ?? 0;
              const isActive = med.status === 'active';

              return (
                <tr key={medId}>
                  <td>
                    <div style={{ fontWeight: 700 }}>{med.medicineName}</div>
                    <div className="text-muted" style={{ fontSize: '0.8rem' }}>
                      {med.strength}
                      {med.genericName ? ` · ${med.genericName}` : ''}
                    </div>
                    <code style={{ fontSize: '0.76rem' }}>{med.medicineId}</code>
                  </td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{patient?.fullName || med.patientId}</div>
                    <div className="text-muted" style={{ fontSize: '0.78rem' }}>
                      {patient?.patientId || med.patientId}
                      {med.prescriptionId ? ` · Rx: ${med.prescriptionId}` : ''}
                    </div>
                  </td>
                  <td>
                    <div>{med.dosageInstructions}</div>
                    <div className="text-muted" style={{ fontSize: '0.8rem' }}>
                      {med.administrationRoute} · {formatFrequencyLabel(med)}
                    </div>
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <div>{med.startDate || '—'}</div>
                    <div className="text-muted" style={{ fontSize: '0.78rem' }}>
                      {med.endDate ? `to ${med.endDate}` : 'Ongoing'} · Added{' '}
                      {formatDateValue(med.createdAt)}
                    </div>
                  </td>
                  <td>
                    <span className="badge badge-neutral">
                      {schCount} {schCount === 1 ? 'schedule' : 'schedules'}
                    </span>
                  </td>
                  <td>
                    <div className="form-stack" style={{ gap: '0.3rem', alignItems: 'flex-start' }}>
                      <StatusBadge status={med.status || 'active'} />
                      {isMedicineReviewDue(med, schedules) && (
                        <span className="badge badge-warning">Review Required</span>
                      )}
                    </div>
                  </td>
                  <td>
                    <div className="table-actions">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => onView?.(med)}
                        aria-label={`View ${med.medicineName}`}
                      >
                        <Eye size={15} />
                        <span>View</span>
                      </button>
                      {onEdit && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => onEdit(med)}
                          aria-label={`Edit ${med.medicineName}`}
                        >
                          <Edit3 size={15} />
                          <span>Edit</span>
                        </button>
                      )}
                      {isActive && onComplete && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => onComplete(med)}
                          aria-label={`Complete ${med.medicineName}`}
                        >
                          <CheckCircle2 size={15} />
                          <span>Complete</span>
                        </button>
                      )}
                      {isActive && onDiscontinue && (
                        <button
                          type="button"
                          className="btn btn-danger-outline btn-sm"
                          onClick={() => onDiscontinue(med)}
                          aria-label={`Discontinue ${med.medicineName}`}
                        >
                          <Ban size={15} />
                          <span>Discontinue</span>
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
          {startIdx + 1}–{Math.min(startIdx + pageSize, medicines.length)} of {medicines.length}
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
              {loadingMoreRemote ? 'Loading...' : 'Load More Medicines'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
});
