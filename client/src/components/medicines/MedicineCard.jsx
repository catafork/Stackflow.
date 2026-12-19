import { Calendar, Clock, Eye, FileText, Pill } from 'lucide-react';
import { StatusBadge } from '../common/StatusBadge';
import { formatFrequencyLabel, formatTime12Hour } from '../../utils/medicineValidation';

export function MedicineCard({
  medicine,
  schedules = [],
  patientName = '',
  onView = null,
  actionLabel = 'View Details',
}) {
  const activeSchedules = schedules.filter((s) => s.status === 'active');
  const scheduleTimes = activeSchedules.flatMap((s) => s.scheduledTimes || []);
  const times = [
    ...new Set(
      scheduleTimes.length > 0 ? scheduleTimes : medicine.administrationTimes || []
    ),
  ].sort();

  return (
    <article className="section-subcard form-stack" style={{ gap: '0.65rem' }}>
      <div className="flex-between" style={{ alignItems: 'flex-start' }}>
        <div>
          <div className="flex-row" style={{ gap: '0.45rem' }}>
            <Pill size={17} color="var(--primary)" />
            <strong style={{ fontSize: '1.02rem' }}>{medicine.medicineName}</strong>
            <span className="text-muted text-sm">({medicine.strength})</span>
          </div>
          {medicine.genericName && (
            <div className="text-muted text-sm">Generic: {medicine.genericName}</div>
          )}
          {patientName && (
            <div className="text-muted text-sm">Patient: <strong>{patientName}</strong></div>
          )}
        </div>
        <StatusBadge status={medicine.status || 'active'} />
      </div>

      <div className="text-sm">
        <strong>Dosage:</strong> {medicine.dosageInstructions} ·{' '}
        <span className="text-muted">
          {medicine.administrationRoute} · {formatFrequencyLabel(medicine)}
        </span>
      </div>

      <div className="flex-row text-muted text-sm" style={{ gap: '0.85rem' }}>
        <span className="flex-row" style={{ gap: '0.3rem' }}>
          <Calendar size={14} />
          {medicine.startDate}
          {medicine.endDate ? ` to ${medicine.endDate}` : ' (Ongoing)'}
        </span>
        {medicine.prescriptionId && (
          <span className="flex-row" style={{ gap: '0.3rem' }}>
            <FileText size={14} /> Rx: <code>{medicine.prescriptionId}</code>
          </span>
        )}
      </div>

      {times.length > 0 && (
        <div className="time-chip-list">
          {times.map((t) => (
            <span key={t} className="time-chip">
              <Clock size={12} /> {formatTime12Hour(t)}
            </span>
          ))}
        </div>
      )}

      {medicine.specialInstructions && (
        <div className="text-muted text-sm">
          <strong>Instructions:</strong> {medicine.specialInstructions}
        </div>
      )}

      {onView && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '0.25rem' }}>
          <button
            type="button"
            className="btn btn-secondary btn-xs"
            onClick={() => onView(medicine)}
          >
            <Eye size={14} />
            <span>{actionLabel}</span>
          </button>
        </div>
      )}
    </article>
  );
}
