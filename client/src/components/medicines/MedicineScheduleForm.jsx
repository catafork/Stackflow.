import { useEffect, useState } from 'react';
import { CalendarClock, Plus, Save, Trash2 } from 'lucide-react';
import { AlertBanner } from '../common/AlertBanner';
import {
  COMMON_TIMEZONES,
  DAYS_OF_WEEK,
  FREQUENCY_OPTIONS,
  getBrowserTimezone,
  validateScheduleForm,
} from '../../utils/medicineValidation';

function buildInitialSchedule(initialSchedule, medicine) {
  const defaultTz = initialSchedule?.timezone || getBrowserTimezone();
  const initialTimes =
    initialSchedule?.scheduledTimes?.length > 0
      ? [...initialSchedule.scheduledTimes]
      : medicine?.administrationTimes?.length > 0
        ? [...medicine.administrationTimes]
        : ['08:00'];

  return {
    frequency: initialSchedule?.frequency || medicine?.frequency || 'Once daily',
    customFrequency: initialSchedule?.customFrequency || medicine?.customFrequency || '',
    scheduledTimes: initialTimes,
    daysOfWeek: initialSchedule?.daysOfWeek ? [...initialSchedule.daysOfWeek] : [],
    startDate: initialSchedule?.startDate || medicine?.startDate || '',
    endDate: initialSchedule?.endDate ?? medicine?.endDate ?? '',
    dosageInstructions:
      initialSchedule?.dosageInstructions || medicine?.dosageInstructions || '',
    instructions: initialSchedule?.instructions || medicine?.specialInstructions || '',
    timezone: defaultTz,
    requiresPharmacistReview: Boolean(
      initialSchedule?.requiresPharmacistReview ?? medicine?.requiresPharmacistReview ?? false
    ),
  };
}

export function MedicineScheduleForm({
  medicine,
  initialSchedule = null,
  onSubmit,
  onCancel = null,
  submitting = false,
  serverError = '',
}) {
  const isEditing = Boolean(initialSchedule);
  const [values, setValues] = useState(() => buildInitialSchedule(initialSchedule, medicine));
  const [fieldErrors, setFieldErrors] = useState({});

  useEffect(() => {
    setValues(buildInitialSchedule(initialSchedule, medicine));
    setFieldErrors({});
  }, [initialSchedule, medicine]);

  const timezoneOptions = COMMON_TIMEZONES.includes(values.timezone)
    ? COMMON_TIMEZONES
    : [values.timezone, ...COMMON_TIMEZONES];

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setValues((prev) => ({ ...prev, [name]: type === 'checkbox' ? checked : value }));
    if (fieldErrors[name]) {
      setFieldErrors((prev) => ({ ...prev, [name]: '' }));
    }
  };

  const handleTimeChange = (idx, newTime) => {
    setValues((prev) => {
      const next = [...prev.scheduledTimes];
      next[idx] = newTime;
      return { ...prev, scheduledTimes: next };
    });
    if (fieldErrors.scheduledTimes) {
      setFieldErrors((prev) => ({ ...prev, scheduledTimes: '' }));
    }
  };

  const handleAddTime = () => {
    if (values.scheduledTimes.length >= 12) return;
    setValues((prev) => ({ ...prev, scheduledTimes: [...prev.scheduledTimes, '20:00'] }));
  };

  const handleRemoveTime = (idx) => {
    if (values.scheduledTimes.length <= 1) return;
    setValues((prev) => ({
      ...prev,
      scheduledTimes: prev.scheduledTimes.filter((_, i) => i !== idx),
    }));
  };

  const toggleDay = (day) => {
    setValues((prev) => {
      const exists = prev.daysOfWeek.includes(day);
      const next = exists
        ? prev.daysOfWeek.filter((d) => d !== day)
        : [...prev.daysOfWeek, day];
      return { ...prev, daysOfWeek: next };
    });
    if (fieldErrors.daysOfWeek) {
      setFieldErrors((prev) => ({ ...prev, daysOfWeek: '' }));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const errors = validateScheduleForm(values, medicine);
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }
    await onSubmit(values);
  };

  return (
    <form className="form-stack" onSubmit={handleSubmit} noValidate>
      {serverError && <AlertBanner type="danger">{serverError}</AlertBanner>}

      {medicine && (
        <div className="section-subcard text-sm">
          <strong>{medicine.medicineName}</strong> ({medicine.strength}) · Prescribed treatment
          period: <strong>{medicine.startDate}</strong>
          {medicine.endDate ? (
            <>
              {' '}
              to <strong>{medicine.endDate}</strong>
            </>
          ) : (
            ' (Ongoing)'
          )}
        </div>
      )}

      <div className="form-grid-2">
        <div className="form-field">
          <label htmlFor="sch-frequency" className="form-label">
            Schedule Frequency *
          </label>
          <select
            id="sch-frequency"
            name="frequency"
            className={`select ${fieldErrors.frequency ? 'input-error' : ''}`}
            value={values.frequency}
            onChange={handleChange}
          >
            {FREQUENCY_OPTIONS.map((freq) => (
              <option key={freq} value={freq}>
                {freq}
              </option>
            ))}
          </select>
          {fieldErrors.frequency && <span className="field-error">{fieldErrors.frequency}</span>}
        </div>

        <div className="form-field">
          <label htmlFor="sch-timezone" className="form-label">
            Patient Local Time Zone *
          </label>
          <select
            id="sch-timezone"
            name="timezone"
            className={`select ${fieldErrors.timezone ? 'input-error' : ''}`}
            value={values.timezone}
            onChange={handleChange}
          >
            {timezoneOptions.map((tz) => (
              <option key={tz} value={tz}>
                {tz}
              </option>
            ))}
          </select>
          {fieldErrors.timezone && <span className="field-error">{fieldErrors.timezone}</span>}
        </div>
      </div>

      {values.frequency === 'Custom' && (
        <div className="form-field">
          <label htmlFor="sch-customFrequency" className="form-label">
            Custom Schedule Frequency *
          </label>
          <input
            id="sch-customFrequency"
            name="customFrequency"
            type="text"
            className={`input ${fieldErrors.customFrequency ? 'input-error' : ''}`}
            value={values.customFrequency}
            onChange={handleChange}
            placeholder="e.g., Every alternate day with dinner"
            required
          />
          {fieldErrors.customFrequency && (
            <span className="field-error">{fieldErrors.customFrequency}</span>
          )}
        </div>
      )}

      {values.frequency === 'Specific days' && (
        <div className="form-field">
          <span className="form-label">Prescribed Days of Week *</span>
          <div className="day-chip-grid" role="group" aria-label="Days of week">
            {DAYS_OF_WEEK.map((day) => {
              const selected = values.daysOfWeek.includes(day);
              return (
                <button
                  key={day}
                  type="button"
                  className={`day-chip ${selected ? 'selected' : ''}`}
                  aria-pressed={selected}
                  onClick={() => toggleDay(day)}
                >
                  {day}
                </button>
              );
            })}
          </div>
          {fieldErrors.daysOfWeek && <span className="field-error">{fieldErrors.daysOfWeek}</span>}
        </div>
      )}

      <div className="form-field">
        <div className="flex-between">
          <span className="form-label">Daily Scheduled Times (24-Hour) *</span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleAddTime}
            disabled={values.scheduledTimes.length >= 12}
          >
            <Plus size={15} />
            <span>Add Time</span>
          </button>
        </div>

        <div className="form-stack" style={{ gap: '0.5rem' }}>
          {values.scheduledTimes.map((timeVal, index) => (
            <div key={index} className="flex-row">
              <input
                aria-label={`Reminder time ${index + 1}`}
                type="time"
                className="input"
                style={{ flex: 1 }}
                value={timeVal}
                onChange={(e) => handleTimeChange(index, e.target.value)}
                required
              />
              {values.scheduledTimes.length > 1 && (
                <button
                  type="button"
                  className="btn btn-danger-outline btn-sm"
                  onClick={() => handleRemoveTime(index)}
                  aria-label={`Remove reminder time ${index + 1}`}
                >
                  <Trash2 size={15} />
                </button>
              )}
            </div>
          ))}
        </div>
        {fieldErrors.scheduledTimes && (
          <span className="field-error">{fieldErrors.scheduledTimes}</span>
        )}
      </div>

      <div className="form-grid-2">
        <div className="form-field">
          <label htmlFor="sch-startDate" className="form-label">
            Schedule Start Date *
          </label>
          <input
            id="sch-startDate"
            name="startDate"
            type="date"
            className={`input ${fieldErrors.startDate ? 'input-error' : ''}`}
            value={values.startDate}
            min={medicine?.startDate || undefined}
            max={medicine?.endDate || undefined}
            onChange={handleChange}
            required
          />
          {fieldErrors.startDate && <span className="field-error">{fieldErrors.startDate}</span>}
        </div>

        <div className="form-field">
          <label htmlFor="sch-endDate" className="form-label">
            Schedule End Date {medicine?.endDate ? `(Max ${medicine.endDate})` : '(Optional)'}
          </label>
          <input
            id="sch-endDate"
            name="endDate"
            type="date"
            className={`input ${fieldErrors.endDate ? 'input-error' : ''}`}
            value={values.endDate}
            min={values.startDate || medicine?.startDate || undefined}
            max={medicine?.endDate || undefined}
            onChange={handleChange}
          />
          {fieldErrors.endDate && <span className="field-error">{fieldErrors.endDate}</span>}
        </div>
      </div>

      <div className="form-field">
        <label htmlFor="sch-dosage" className="form-label">
          Prescribed Dosage Instructions
        </label>
        <input
          id="sch-dosage"
          name="dosageInstructions"
          type="text"
          className="input"
          value={values.dosageInstructions}
          onChange={handleChange}
          placeholder="Mirrors verified prescription dosage"
        />
      </div>

      <div className="form-field">
        <label htmlFor="sch-instructions" className="form-label">
          Special Schedule Instructions (Optional)
        </label>
        <textarea
          id="sch-instructions"
          name="instructions"
          className="textarea"
          value={values.instructions}
          onChange={handleChange}
          placeholder="e.g., 30 minutes before meals"
        />
      </div>

      <label className="checkbox-label">
        <input
          type="checkbox"
          name="requiresPharmacistReview"
          checked={values.requiresPharmacistReview}
          onChange={handleChange}
        />
        <span>
          Require pharmacist review before automatically marking this medicine completed
        </span>
      </label>

      <div className="form-actions">
        {onCancel && (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onCancel}
            disabled={submitting}
          >
            Cancel
          </button>
        )}
        <button type="submit" className="btn btn-primary" disabled={submitting}>
          {isEditing ? <Save size={17} /> : <CalendarClock size={17} />}
          <span>
            {submitting
              ? 'Saving schedule...'
              : isEditing
                ? 'Update Schedule'
                : 'Create Medicine Schedule'}
          </span>
        </button>
      </div>
    </form>
  );
}
