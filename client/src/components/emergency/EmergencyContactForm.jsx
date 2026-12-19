import { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import {
  EMERGENCY_PRIORITIES,
  formatPhoneDisplay,
  validateEmergencyContact,
} from '../../utils/emergencyValidation';
import { AlertBanner } from '../common/AlertBanner';
import { Modal } from '../common/Modal';

const EMPTY_FORM = {
  fullName: '',
  relationship: '',
  phoneNumber: '',
  email: '',
  notes: '',
  priority: 'secondary',
};

export function EmergencyContactForm({
  open,
  title = 'Add Emergency Contact',
  initialValues = null,
  hasExistingPrimary = false,
  linkedLabel = '',
  submitting = false,
  onSubmit,
  onClose,
}) {
  const [values, setValues] = useState(EMPTY_FORM);
  const [errors, setErrors] = useState({});
  const [submitError, setSubmitError] = useState('');

  useEffect(() => {
    if (!open) return;
    setValues({
      fullName: initialValues?.fullName || '',
      relationship: initialValues?.relationship || '',
      phoneNumber: initialValues?.phoneNumber || '',
      email: initialValues?.email || '',
      notes: initialValues?.notes || '',
      priority: initialValues?.priority || (hasExistingPrimary ? 'secondary' : 'primary'),
    });
    setErrors({});
    setSubmitError('');
  }, [open, initialValues, hasExistingPrimary]);

  const handleChange = (field) => (e) => {
    const val = e.target.value;
    setValues((prev) => ({ ...prev, [field]: val }));
    setErrors((prev) => ({ ...prev, [field]: '' }));
  };

  const handlePhoneBlur = () => {
    if (values.phoneNumber.trim()) {
      setValues((prev) => ({ ...prev, phoneNumber: formatPhoneDisplay(prev.phoneNumber) }));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitError('');
    const validation = validateEmergencyContact(values);
    if (Object.keys(validation).length > 0) {
      setErrors(validation);
      return;
    }

    try {
      await onSubmit(values);
    } catch (err) {
      setSubmitError(err?.message || 'Unable to save emergency contact.');
    }
  };

  return (
    <Modal open={open} title={title} onClose={onClose}>
      <form className="form-stack" onSubmit={handleSubmit} noValidate>
        {linkedLabel && (
          <AlertBanner type="info">
            Adding connected family member <strong>{linkedLabel}</strong> as an emergency contact.
            Confirm their phone number below before saving.
          </AlertBanner>
        )}

        {submitError && <AlertBanner type="danger">{submitError}</AlertBanner>}

        <div className="form-grid-2">
          <div className="form-field">
            <label className="form-label" htmlFor="emg-fullName">
              Full Name *
            </label>
            <input
              id="emg-fullName"
              type="text"
              className={`input ${errors.fullName ? 'input-error' : ''}`}
              placeholder="e.g., Sita Sharma"
              value={values.fullName}
              onChange={handleChange('fullName')}
              required
            />
            {errors.fullName && <span className="field-error">{errors.fullName}</span>}
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="emg-relationship">
              Relationship (Optional)
            </label>
            <input
              id="emg-relationship"
              type="text"
              className="input"
              placeholder="e.g., Spouse, Daughter, Neighbor, Doctor"
              value={values.relationship}
              onChange={handleChange('relationship')}
            />
          </div>
        </div>

        <div className="form-grid-2">
          <div className="form-field">
            <label className="form-label" htmlFor="emg-phoneNumber">
              Phone Number *
            </label>
            <input
              id="emg-phoneNumber"
              type="tel"
              className={`input ${errors.phoneNumber ? 'input-error' : ''}`}
              placeholder="e.g., +977 9801234567"
              value={values.phoneNumber}
              onChange={handleChange('phoneNumber')}
              onBlur={handlePhoneBlur}
              required
            />
            {errors.phoneNumber ? (
              <span className="field-error">{errors.phoneNumber}</span>
            ) : (
              <span className="field-hint">
                Include country code if calling internationally. No Medi Reminder account required.
              </span>
            )}
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="emg-priority">
              Priority
            </label>
            <select
              id="emg-priority"
              className="select"
              value={values.priority}
              onChange={handleChange('priority')}
            >
              {EMERGENCY_PRIORITIES.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <span className="field-hint">
              Primary contact appears first for quick calling.
            </span>
          </div>
        </div>

        <div className="form-field">
          <label className="form-label" htmlFor="emg-email">
            Email Address (Optional)
          </label>
          <input
            id="emg-email"
            type="email"
            className={`input ${errors.email ? 'input-error' : ''}`}
            placeholder="name@example.com"
            value={values.email}
            onChange={handleChange('email')}
          />
          {errors.email && <span className="field-error">{errors.email}</span>}
        </div>

        <div className="form-field">
          <label className="form-label" htmlFor="emg-notes">
            Additional Contact Info / Notes (Optional)
          </label>
          <textarea
            id="emg-notes"
            className="textarea"
            rows={2}
            placeholder="e.g., Lives 10 minutes away, alternate landline number, best time to call"
            value={values.notes}
            onChange={handleChange('notes')}
          />
        </div>

        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            <Save size={16} />
            <span>{submitting ? 'Saving...' : 'Save Contact'}</span>
          </button>
        </div>
      </form>
    </Modal>
  );
}
