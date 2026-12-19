import { memo, useState } from 'react';
import {
  AlarmClock,
  CheckCircle2,
  Clock,
  ExternalLink,
  Info,
  Pill,
  SkipForward,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { StatusBadge } from '../common/StatusBadge';
import { formatTime12Hour } from '../../utils/medicineValidation';
import { formatDateValue } from '../../utils/patientValidation';
import {
  formatCountdownLabel,
  formatReminderClockTime,
  SNOOZE_DURATION_OPTIONS,
  toMillisSafe,
} from '../../utils/reminderEngine';

export const ReminderCard = memo(function ReminderCard({
  reminder,
  medicine = null,
  schedule = null,
  preferences = null,
  nowMs = Date.now(),
  canRecord = false,
  busy = false,
  onTaken = null,
  onSkipped = null,
  onSnooze = null,
}) {
  const [showSkipBox, setShowSkipBox] = useState(false);
  const [skipReason, setSkipReason] = useState('');
  const [snoozeMinutes, setSnoozeMinutes] = useState(
    preferences?.snoozeDurationMinutes || 10
  );

  const effectiveStatus = reminder.effectiveStatus || reminder.status || 'upcoming';
  const isTerminal = effectiveStatus === 'taken' || effectiveStatus === 'skipped';
  const snoozeCount = Number(reminder.snoozeCount || 0);
  const maxSnoozes = preferences?.maxSnoozeAttempts ?? 3;
  const canSnoozeMore = snoozeCount < maxSnoozes && effectiveStatus !== 'missed';

  const scheduledAtMs = toMillisSafe(reminder.scheduledAt);
  const snoozedUntilMs = toMillisSafe(reminder.snoozedUntil);
  const triggerMs =
    effectiveStatus === 'snoozed' && snoozedUntilMs > 0 ? snoozedUntilMs : scheduledAtMs;

  const medicineName = medicine?.medicineName || 'Scheduled Medicine';
  const strength = medicine?.strength || '';
  const dosage = schedule?.dosageInstructions || medicine?.dosageInstructions || 'Take as prescribed';
  const instructions = schedule?.instructions || medicine?.specialInstructions || '';
  const route = medicine?.administrationRoute || '';

  const handleConfirmSkip = async () => {
    if (!onSkipped) return;
    await onSkipped(reminder, skipReason);
    setShowSkipBox(false);
    setSkipReason('');
  };

  return (
    <article
      className={`reminder-card status-${effectiveStatus}`}
      aria-label={`Medicine reminder for ${medicineName}`}
    >
      <div className="flex-between" style={{ alignItems: 'flex-start' }}>
        <div style={{ minWidth: 0 }}>
          <div className="flex-row" style={{ gap: '0.5rem' }}>
            <Pill size={18} color="var(--primary)" aria-hidden="true" />
            <strong style={{ fontSize: '1.06rem' }}>
              {medicineName}
              {strength ? ` (${strength})` : ''}
            </strong>
            <StatusBadge status={effectiveStatus} />
            {snoozeCount > 0 && !isTerminal && (
              <span className="badge badge-info">
                Snoozed {snoozeCount}/{maxSnoozes}
              </span>
            )}
          </div>

          <div className="text-sm mt-1" style={{ fontWeight: 500 }}>
            {dosage}
            {route ? ` · ${route}` : ''}
          </div>

          {instructions && (
            <div className="text-muted text-sm flex-row mt-1" style={{ gap: '0.35rem' }}>
              <Info size={14} aria-hidden="true" />
              <span>{instructions}</span>
            </div>
          )}
        </div>

        <div style={{ textAlign: 'right', flexShrink: 0 }}>
          <div className="flex-row" style={{ justifyContent: 'flex-end', gap: '0.35rem' }}>
            <Clock size={15} color="var(--text-muted)" aria-hidden="true" />
            <strong>{formatTime12Hour(reminder.scheduledTime)}</strong>
          </div>
          <div className="text-muted text-sm">
            {reminder.timezone || preferences?.timezone || 'UTC'}
          </div>
          {!isTerminal && effectiveStatus !== 'missed' && (
            <div className="text-sm" style={{ fontWeight: 600, color: 'var(--primary)' }}>
              {effectiveStatus === 'snoozed' && snoozedUntilMs > 0
                ? `Snoozed until ${formatReminderClockTime(snoozedUntilMs, reminder.timezone)}`
                : formatCountdownLabel(triggerMs, nowMs)}
            </div>
          )}
          {effectiveStatus === 'missed' && (
            <div className="text-sm" style={{ fontWeight: 600, color: 'var(--danger)' }}>
              Confirmation window passed
            </div>
          )}
        </div>
      </div>

      {/* Confirmation metadata for completed or missed items */}
      {effectiveStatus === 'taken' && (
        <div className="text-sm text-muted">
          Confirmed <strong>Taken</strong> at {formatDateValue(reminder.takenAt, true)}
        </div>
      )}
      {effectiveStatus === 'skipped' && (
        <div className="text-sm text-muted">
          Marked <strong>Skipped</strong> at {formatDateValue(reminder.skippedAt, true)}
          {reminder.skipReason ? ` · Note: ${reminder.skipReason}` : ''}
        </div>
      )}

      {/* Optional skip reason inline form */}
      {showSkipBox && !isTerminal && canRecord && (
        <div className="section-subcard form-stack">
          <label htmlFor={`skip-reason-${reminder.reminderId}`} className="form-label">
            Reason for skipping (Optional)
          </label>
          <input
            id={`skip-reason-${reminder.reminderId}`}
            type="text"
            className="input"
            value={skipReason}
            onChange={(e) => setSkipReason(e.target.value)}
            placeholder="e.g., Doctor advised hold, feeling unwell, out of stock"
            maxLength={240}
          />
          <div className="form-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setShowSkipBox(false)}
              disabled={busy}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-danger-outline btn-sm"
              onClick={handleConfirmSkip}
              disabled={busy}
            >
              {busy ? 'Saving...' : 'Confirm Skipped'}
            </button>
          </div>
        </div>
      )}

      {/* Action Footer */}
      <div className="reminder-actions">
        {canRecord && !isTerminal && (
          <>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={busy}
              onClick={() => onTaken?.(reminder)}
            >
              <CheckCircle2 size={16} />
              <span>{busy ? 'Saving...' : 'Taken'}</span>
            </button>

            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={busy}
              onClick={() => setShowSkipBox((s) => !s)}
            >
              <SkipForward size={16} />
              <span>Skipped</span>
            </button>

            {canSnoozeMore && (
              <div className="flex-row" style={{ gap: '0.35rem' }}>
                <select
                  aria-label={`Snooze duration for ${medicineName}`}
                  className="select"
                  style={{ width: 'auto', minHeight: '36px', padding: '0.3rem 0.65rem' }}
                  value={snoozeMinutes}
                  onChange={(e) => setSnoozeMinutes(Number(e.target.value))}
                  disabled={busy}
                >
                  {SNOOZE_DURATION_OPTIONS.map((m) => (
                    <option key={m} value={m}>
                      {m} min
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={busy}
                  onClick={() => onSnooze?.(reminder, snoozeMinutes)}
                >
                  <AlarmClock size={16} />
                  <span>Snooze</span>
                </button>
              </div>
            )}
          </>
        )}

        <Link
          to={`/medicines/${reminder.medicineId}`}
          className="btn btn-ghost btn-sm"
          style={{ marginLeft: 'auto' }}
        >
          <ExternalLink size={14} />
          <span>Medicine Details</span>
        </Link>
      </div>
    </article>
  );
});
