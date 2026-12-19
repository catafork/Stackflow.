import { useEffect, useState } from 'react';
import { Pill, Plus, Save, Trash2 } from 'lucide-react';
import { AlertBanner } from '../common/AlertBanner';
import {
  ADMINISTRATION_ROUTES,
  FREQUENCY_OPTIONS,
  getTodayIsoDate,
  validateMedicineForm,
} from '../../utils/medicineValidation';

const DEFAULT_TIMES_BY_FREQUENCY = {
  'Once daily': ['08:00'],
  'Twice daily': ['08:00', '20:00'],
  'Three times daily': ['08:00', '14:00', '20:00'],
  'Four times daily': ['08:00', '12:00', '17:00', '21:00'],
  'Every 8 hours': ['07:00', '15:00', '23:00'],
  'Every 12 hours': ['08:00', '20:00'],
  Weekly: ['08:00'],
  'Specific days': ['08:00'],
  Custom: ['08:00'],
};

function buildInitial(initialMedicine, preselectedPatientId) {
  const freq = initialMedicine?.frequency || 'Once daily';
  return {
    patientId: initialMedicine?.patientId || preselectedPatientId || '',
    medicineName: initialMedicine?.medicineName || '',
    genericName: initialMedicine?.genericName || '',
    description: initialMedicine?.description || '',
    strength: initialMedicine?.strength || '',
    dosageInstructions: initialMedicine?.dosageInstructions || '',
    administrationRoute: initialMedicine?.administrationRoute || 'Oral',
    frequency: freq,
    customFrequency: initialMedicine?.customFrequency || '',
    administrationTimes:
      initialMedicine?.administrationTimes?.length > 0
        ? [...initialMedicine.administrationTimes]
        : initialMedicine
          ? []
          : [...(DEFAULT_TIMES_BY_FREQUENCY[freq] || ['08:00'])],
    startDate: initialMedicine?.startDate || getTodayIsoDate(),
    endDate: initialMedicine?.endDate || '',
    specialInstructions: initialMedicine?.specialInstructions || '',
    requiresPharmacistReview: Boolean(initialMedicine?.requiresPharmacistReview),
    prescriptionId: initialMedicine?.prescriptionId || '',
    prescriberName: initialMedicine?.prescribingInformation?.prescriberName || '',
    clinicName: initialMedicine?.prescribingInformation?.clinicName || '',
    prescriptionDate: initialMedicine?.prescribingInformation?.prescriptionDate || '',
    prescribingNotes: initialMedicine?.prescribingInformation?.notes || '',
    verifiedByPharmacist: Boolean(
      initialMedicine?.prescribingInformation?.verifiedByPharmacist ?? false
    ),
  };
}

export function MedicineForm({
  patients = [],
  initialMedicine = null,
  preselectedPatientId = '',
  fixedOwnerLabel = '',
  canManagePrescriptions = true,
  onSubmit,
  onCancel = null,
  submitting = false,
  serverError = '',
  submitLabel = null,
}) {
  const isEditing = Boolean(initialMedicine);
  const [values, setValues] = useState(() =>
    buildInitial(initialMedicine, preselectedPatientId)
  );
  const [fieldErrors, setFieldErrors] = useState({});

  useEffect(() => {
    setValues(buildInitial(initialMedicine, preselectedPatientId));
    setFieldErrors({});
  }, [initialMedicine, preselectedPatientId]);

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setValues((prev) => {
      const next = {
        ...prev,
        [name]: type === 'checkbox' ? checked : value,
      };
      // When selecting a new frequency on a new medicine, auto-populate sensible daily times
      if (name === 'frequency' && !isEditing && DEFAULT_TIMES_BY_FREQUENCY[value]) {
        next.administrationTimes = [...DEFAULT_TIMES_BY_FREQUENCY[value]];
      }
      return next;
    });
    if (fieldErrors[name]) {
      setFieldErrors((prev) => ({ ...prev, [name]: '' }));
    }
  };

  const handleAddAdminTime = () => {
    if (values.administrationTimes.length >= 12) return;
    const defaultNext = values.administrationTimes.length === 0 ? '08:00' : '20:00';
    setValues((prev) => ({
      ...prev,
      administrationTimes: [...prev.administrationTimes, defaultNext],
    }));
  };

  const handleAdminTimeChange = (idx, nextTime) => {
    setValues((prev) => {
      const next = [...prev.administrationTimes];
      next[idx] = nextTime;
      return { ...prev, administrationTimes: next };
    });
  };

  const handleRemoveAdminTime = (idx) => {
    setValues((prev) => ({
      ...prev,
      administrationTimes: prev.administrationTimes.filter((_, i) => i !== idx),
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const errors = validateMedicineForm(values, { isUpdate: isEditing });
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }
    await onSubmit(values);
  };

  return (
    <form className="form-stack" onSubmit={handleSubmit} noValidate>
      {serverError && <AlertBanner type="danger">{serverError}</AlertBanner>}

      <AlertBanner type="info">
        Enter medicine details strictly from a verified prescription or authorized clinical
        instruction. Medi Alarm records prescribed regimens and does not independently calculate
        dosages or recommend treatments.
      </AlertBanner>

      {!isEditing && patients.length > 0 && (
        <div className="form-field">
          <label htmlFor="med-patientId" className="form-label">
            Care Profile / Account *
          </label>
          <select
            id="med-patientId"
            name="patientId"
            className={`select ${fieldErrors.patientId ? 'input-error' : ''}`}
            value={values.patientId}
            onChange={handleChange}
            required
          >
            <option value="">Select a profile...</option>
            {patients.map((p) => {
              const id = p.docId || p.patientId || p.id;
              return (
                <option key={id} value={id}>
                  {p.fullName}
                  {p.isSelf ? ' (My Profile)' : ''}
                  {p.status === 'inactive' ? ' [Inactive]' : ''}
                </option>
              );
            })}
          </select>
          {fieldErrors.patientId && <span className="field-error">{fieldErrors.patientId}</span>}
        </div>
      )}

      {!isEditing && patients.length === 0 && fixedOwnerLabel && (
        <div className="section-subcard text-sm">
          Recording medicine for: <strong>{fixedOwnerLabel}</strong>
        </div>
      )}

      <div className="form-grid-2">
        <div className="form-field">
          <label htmlFor="med-name" className="form-label">
            Medicine Name *
          </label>
          <input
            id="med-name"
            name="medicineName"
            type="text"
            className={`input ${fieldErrors.medicineName ? 'input-error' : ''}`}
            value={values.medicineName}
            onChange={handleChange}
            placeholder="e.g., Metformin HCl"
            required
          />
          {fieldErrors.medicineName && (
            <span className="field-error">{fieldErrors.medicineName}</span>
          )}
        </div>

        <div className="form-field">
          <label htmlFor="med-generic" className="form-label">
            Generic Name (Optional)
          </label>
          <input
            id="med-generic"
            name="genericName"
            type="text"
            className="input"
            value={values.genericName}
            onChange={handleChange}
            placeholder="e.g., Metformin"
          />
        </div>
      </div>

      <div className="form-grid-2">
        <div className="form-field">
          <label htmlFor="med-strength" className="form-label">
            Medicine Strength *
          </label>
          <input
            id="med-strength"
            name="strength"
            type="text"
            className={`input ${fieldErrors.strength ? 'input-error' : ''}`}
            value={values.strength}
            onChange={handleChange}
            placeholder="e.g., 500 mg, 10 mg/5 mL"
            required
          />
          {fieldErrors.strength && <span className="field-error">{fieldErrors.strength}</span>}
        </div>

        <div className="form-field">
          <label htmlFor="med-route" className="form-label">
            Route of Administration *
          </label>
          <select
            id="med-route"
            name="administrationRoute"
            className={`select ${fieldErrors.administrationRoute ? 'input-error' : ''}`}
            value={values.administrationRoute}
            onChange={handleChange}
            required
          >
            {ADMINISTRATION_ROUTES.map((route) => (
              <option key={route} value={route}>
                {route}
              </option>
            ))}
          </select>
          {fieldErrors.administrationRoute && (
            <span className="field-error">{fieldErrors.administrationRoute}</span>
          )}
        </div>
      </div>

      <div className="form-grid-2">
        <div className="form-field">
          <label htmlFor="med-dosage" className="form-label">
            Dosage Instructions (As Prescribed) *
          </label>
          <input
            id="med-dosage"
            name="dosageInstructions"
            type="text"
            className={`input ${fieldErrors.dosageInstructions ? 'input-error' : ''}`}
            value={values.dosageInstructions}
            onChange={handleChange}
            placeholder="e.g., Take 1 tablet by mouth with meals"
            required
          />
          {fieldErrors.dosageInstructions && (
            <span className="field-error">{fieldErrors.dosageInstructions}</span>
          )}
        </div>

        <div className="form-field">
          <label htmlFor="med-frequency" className="form-label">
            Prescribed Frequency *
          </label>
          <select
            id="med-frequency"
            name="frequency"
            className={`select ${fieldErrors.frequency ? 'input-error' : ''}`}
            value={values.frequency}
            onChange={handleChange}
            required
          >
            {FREQUENCY_OPTIONS.map((freq) => (
              <option key={freq} value={freq}>
                {freq}
              </option>
            ))}
          </select>
          {fieldErrors.frequency && <span className="field-error">{fieldErrors.frequency}</span>}
        </div>
      </div>

      {values.frequency === 'Custom' && (
        <div className="form-field">
          <label htmlFor="med-customFrequency" className="form-label">
            Custom Prescribed Frequency *
          </label>
          <input
            id="med-customFrequency"
            name="customFrequency"
            type="text"
            className={`input ${fieldErrors.customFrequency ? 'input-error' : ''}`}
            value={values.customFrequency}
            onChange={handleChange}
            placeholder="e.g., Every other morning, or Monday/Wednesday/Friday"
            required
          />
          {fieldErrors.customFrequency && (
            <span className="field-error">{fieldErrors.customFrequency}</span>
          )}
        </div>
      )}

      <div className="form-field">
        <div className="flex-between">
          <span className="form-label">Specific Administration Times (Optional)</span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleAddAdminTime}
            disabled={values.administrationTimes.length >= 12}
          >
            <Plus size={15} />
            <span>Add Time</span>
          </button>
        </div>
        {values.administrationTimes.length === 0 ? (
          <span className="field-hint">
            Add prescribed daily times here to auto-create an active reminder schedule, or configure
            detailed schedules later on the Medicine Details page.
          </span>
        ) : (
          <div className="form-stack" style={{ gap: '0.45rem' }}>
            {values.administrationTimes.map((timeVal, idx) => (
              <div key={idx} className="flex-row">
                <input
                  aria-label={`Administration time ${idx + 1}`}
                  type="time"
                  className="input"
                  style={{ flex: 1 }}
                  value={timeVal}
                  onChange={(e) => handleAdminTimeChange(idx, e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-danger-outline btn-sm"
                  onClick={() => handleRemoveAdminTime(idx)}
                  aria-label={`Remove administration time ${idx + 1}`}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
          </div>
        )}
        {fieldErrors.administrationTimes && (
          <span className="field-error">{fieldErrors.administrationTimes}</span>
        )}
      </div>

      <div className="form-grid-2">
        <div className="form-field">
          <label htmlFor="med-startDate" className="form-label">
            Treatment Start Date *
          </label>
          <input
            id="med-startDate"
            name="startDate"
            type="date"
            className={`input ${fieldErrors.startDate ? 'input-error' : ''}`}
            value={values.startDate}
            onChange={handleChange}
            required
          />
          {fieldErrors.startDate && <span className="field-error">{fieldErrors.startDate}</span>}
        </div>

        <div className="form-field">
          <label htmlFor="med-endDate" className="form-label">
            Treatment End Date (Optional for ongoing)
          </label>
          <input
            id="med-endDate"
            name="endDate"
            type="date"
            className={`input ${fieldErrors.endDate ? 'input-error' : ''}`}
            value={values.endDate}
            onChange={handleChange}
          />
          {fieldErrors.endDate && <span className="field-error">{fieldErrors.endDate}</span>}
        </div>
      </div>

      <div className="form-field">
        <label htmlFor="med-description" className="form-label">
          Medicine Description (Optional)
        </label>
        <textarea
          id="med-description"
          name="description"
          className="textarea"
          value={values.description}
          onChange={handleChange}
          placeholder="Tablet appearance, purpose summary, or packaging notes"
        />
      </div>

      <div className="form-field">
        <label htmlFor="med-special" className="form-label">
          Special Instructions (Optional)
        </label>
        <textarea
          id="med-special"
          name="specialInstructions"
          className="textarea"
          value={values.specialInstructions}
          onChange={handleChange}
          placeholder="e.g., Take after breakfast, store refrigerated, avoid grapefruit"
        />
      </div>

      <div className="section-subcard form-stack">
        <div className="flex-between">
          <h3 style={{ margin: 0, fontSize: '1rem' }}>
            Prescription Reference &amp; Prescribing Information
          </h3>
          {!canManagePrescriptions && (
            <span className="badge badge-neutral">Manage Prescriptions: Denied</span>
          )}
        </div>

        {!canManagePrescriptions && (
          <p className="text-muted text-sm" style={{ margin: 0 }}>
            The profile owner has not granted <strong>Manage prescriptions</strong> permission.
            Existing prescription details are preserved and cannot be modified.
          </p>
        )}

        <div className="form-grid-2">
          <div className="form-field">
            <label htmlFor="med-rxId" className="form-label">
              Prescription Reference ID
            </label>
            <input
              id="med-rxId"
              name="prescriptionId"
              type="text"
              className="input"
              value={values.prescriptionId}
              onChange={handleChange}
              placeholder="e.g., RX-2026-0042"
              disabled={!canManagePrescriptions}
            />
          </div>

          <div className="form-field">
            <label htmlFor="med-rxDate" className="form-label">
              Prescription Date
            </label>
            <input
              id="med-rxDate"
              name="prescriptionDate"
              type="date"
              className="input"
              value={values.prescriptionDate}
              onChange={handleChange}
              disabled={!canManagePrescriptions}
            />
          </div>
        </div>

        <div className="form-grid-2">
          <div className="form-field">
            <label htmlFor="med-prescriber" className="form-label">
              Prescribing Doctor / Clinician
            </label>
            <input
              id="med-prescriber"
              name="prescriberName"
              type="text"
              className="input"
              value={values.prescriberName}
              onChange={handleChange}
              placeholder="e.g., Dr. Elena Morales"
              disabled={!canManagePrescriptions}
            />
          </div>

          <div className="form-field">
            <label htmlFor="med-clinic" className="form-label">
              Hospital / Clinic Name
            </label>
            <input
              id="med-clinic"
              name="clinicName"
              type="text"
              className="input"
              value={values.clinicName}
              onChange={handleChange}
              placeholder="e.g., City Medical Center"
              disabled={!canManagePrescriptions}
            />
          </div>
        </div>

        <div className="form-field">
          <label htmlFor="med-rxNotes" className="form-label">
            Prescribing Notes (Optional)
          </label>
          <input
            id="med-rxNotes"
            name="prescribingNotes"
            type="text"
            className="input"
            value={values.prescribingNotes}
            onChange={handleChange}
            placeholder="Refill count or verification reference"
            disabled={!canManagePrescriptions}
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
            Requires pharmacist review at end date (prevents automatic completion after treatment
            end date)
          </span>
        </label>

        <label className="checkbox-label">
          <input
            type="checkbox"
            name="verifiedByPharmacist"
            checked={values.verifiedByPharmacist}
            onChange={handleChange}
          />
          <span>
            I confirm these medicine details and dosage instructions match a verified prescription
            or authorized clinical order. *
          </span>
        </label>
        {fieldErrors.verifiedByPharmacist && (
          <span className="field-error">{fieldErrors.verifiedByPharmacist}</span>
        )}
      </div>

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
          {isEditing ? <Save size={17} /> : <Pill size={17} />}
          <span>
            {submitting
              ? isEditing
                ? 'Saving medicine...'
                : 'Adding medicine...'
              : submitLabel || (isEditing ? 'Save Medicine Changes' : 'Save Medicine Record')}
          </span>
        </button>
      </div>
    </form>
  );
}
