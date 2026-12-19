import { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Clock,
  Pill,
  Plus,
  Save,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { usePreferences } from '../../context/PreferencesContext';
import { AlertBanner } from '../common/AlertBanner';
import {
  ADMINISTRATION_ROUTES,
  formatTime12Hour,
  FREQUENCY_OPTIONS,
  getTodayIsoDate,
  validateMedicineForm,
} from '../../utils/medicineValidation';
import {
  FIELD_STATUS_META,
} from '../../utils/aiMedicalValidation';
import {
  describeFrequencyAutoSlots,
  getAutoTimesForFrequency,
  matchRoutineSlotLabel,
  ROUTINE_SLOTS,
  sanitizeRoutineTimes,
} from '../../utils/routineTimes';

function buildInitial(initialMedicine, preselectedPatientId, routineTimes, aiPrefill = null) {
  if (aiPrefill?.values && !initialMedicine) {
    const pv = aiPrefill.values;
    const freq = pv.frequency || 'As directed';
    const times =
      Array.isArray(pv.administrationTimes) && pv.administrationTimes.length > 0
        ? [...pv.administrationTimes]
        : [];
    return {
      patientId: preselectedPatientId || '',
      medicineName: pv.medicineName || '',
      genericName: pv.genericName || '',
      description: pv.description || '',
      strength: pv.strength || '',
      dosageInstructions: pv.dosageInstructions || '',
      administrationRoute: pv.administrationRoute || 'Oral',
      frequency: freq,
      customFrequency: pv.customFrequency || '',
      administrationTimes: times,
      startDate: pv.startDate || getTodayIsoDate(),
      endDate: pv.endDate || '',
      specialInstructions: pv.specialInstructions || '',
      requiresPharmacistReview: false,
      prescriptionId: '',
      prescriberName: pv.prescriberName || '',
      clinicName: pv.clinicName || '',
      prescriptionDate: pv.prescriptionDate || '',
      prescribingNotes: '',
      verifiedByPharmacist: false,
    };
  }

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
          : getAutoTimesForFrequency(freq, routineTimes),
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
  aiPrefill = null,
  preselectedPatientId = '',
  fixedOwnerLabel = '',
  canManagePrescriptions = true,
  onSubmit,
  onCancel = null,
  submitting = false,
  serverError = '',
  submitLabel = null,
}) {
  const { routineTimes, updateRoutineTimes } = usePreferences();
  const isEditing = Boolean(initialMedicine);
  const [values, setValues] = useState(() =>
    buildInitial(initialMedicine, preselectedPatientId, routineTimes, aiPrefill)
  );
  const [fieldErrors, setFieldErrors] = useState({});
  const [editingRoutine, setEditingRoutine] = useState(false);
  const [showMoreOptions, setShowMoreOptions] = useState(() => !canManagePrescriptions);
  const [routineDraft, setRoutineDraft] = useState(() => sanitizeRoutineTimes(routineTimes));
  const [savingRoutine, setSavingRoutine] = useState(false);
  const [routineSavedMsg, setRoutineSavedMsg] = useState('');

  useEffect(() => {
    setValues(buildInitial(initialMedicine, preselectedPatientId, routineTimes, aiPrefill));
    setFieldErrors({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialMedicine, preselectedPatientId, aiPrefill]);

  const renderAiBadge = (fieldKey) => {
    if (!aiPrefill?.fieldVerificationStatus) return null;
    const status = aiPrefill.fieldVerificationStatus[fieldKey];
    if (!status) return null;
    const meta = FIELD_STATUS_META[status];
    if (!meta) return null;
    return (
      <span
        className={`badge ${meta.badgeClass}`}
        style={{ marginLeft: '0.4rem', fontSize: '0.7rem', padding: '0.1rem 0.45rem' }}
      >
        {meta.label}
      </span>
    );
  };

  useEffect(() => {
    setRoutineDraft(sanitizeRoutineTimes(routineTimes));
  }, [routineTimes]);

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setValues((prev) => {
      const next = {
        ...prev,
        [name]: type === 'checkbox' ? checked : value,
      };
      // Automatically select reminder times from Wake-up / Lunch / Dinner / Sleeping routine
      // whenever the user changes Prescribed Frequency
      if (name === 'frequency' && !isEditing) {
        next.administrationTimes = getAutoTimesForFrequency(value, routineTimes);
      }
      return next;
    });
    if (fieldErrors[name]) {
      setFieldErrors((prev) => ({ ...prev, [name]: '' }));
    }
  };

  const handleToggleRoutineChip = (slotTime) => {
    setValues((prev) => {
      const exists = prev.administrationTimes.includes(slotTime);
      const nextTimes = exists
        ? prev.administrationTimes.filter((t) => t !== slotTime)
        : [...prev.administrationTimes, slotTime].sort();
      return { ...prev, administrationTimes: nextTimes };
    });
  };

  const handleApplyFrequencyAutoTimes = (customRoutine = routineTimes) => {
    setValues((prev) => ({
      ...prev,
      administrationTimes: getAutoTimesForFrequency(prev.frequency, customRoutine),
    }));
  };

  const handleSaveDefaultRoutine = async () => {
    setSavingRoutine(true);
    setRoutineSavedMsg('');
    try {
      const clean = sanitizeRoutineTimes(routineDraft);
      await updateRoutineTimes(clean);
      setValues((prev) => ({
        ...prev,
        administrationTimes: getAutoTimesForFrequency(prev.frequency, clean),
      }));
      setEditingRoutine(false);
      setRoutineSavedMsg('Default routine times updated and applied.');
      setTimeout(() => setRoutineSavedMsg(''), 3000);
    } finally {
      setSavingRoutine(false);
    }
  };

  const handleAddAdminTime = () => {
    if (values.administrationTimes.length >= 12) return;
    const unusedSlot = ROUTINE_SLOTS.map((s) => routineTimes[s.key]).find(
      (t) => !values.administrationTimes.includes(t)
    );
    const defaultNext = unusedSlot || '20:00';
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

      {aiPrefill && (
        <AlertBanner type="warning">
          <strong>AI-Populated Draft:</strong> Fields populated from your uploaded image are tagged
          below. Please verify every field—especially dosage, frequency, and times—before saving.
        </AlertBanner>
      )}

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
            Medicine Name * {renderAiBadge('medicineName')}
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
          <label htmlFor="med-strength" className="form-label">
            Medicine Strength * {renderAiBadge('strength')}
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
      </div>

      <div className="form-grid-2">
        <div className="form-field">
          <label htmlFor="med-dosage" className="form-label">
            Dosage Instructions (As Prescribed) * {renderAiBadge('dosageInstructions')}
          </label>
          <input
            id="med-dosage"
            name="dosageInstructions"
            type="text"
            className={`input ${fieldErrors.dosageInstructions ? 'input-error' : ''}`}
            value={values.dosageInstructions}
            onChange={handleChange}
            placeholder="e.g., Take 1 tablet after meal"
            required
          />
          {fieldErrors.dosageInstructions && (
            <span className="field-error">{fieldErrors.dosageInstructions}</span>
          )}
        </div>

        <div className="form-field">
          <label htmlFor="med-frequency" className="form-label">
            Prescribed Frequency * {renderAiBadge('frequency')}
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
        <div className="flex-between" style={{ flexWrap: 'wrap', gap: '0.5rem' }}>
          <div>
            <span className="form-label">Reminder Times (Auto-Selected by Frequency)</span>
            <div className="field-hint" style={{ marginTop: '0.1rem' }}>
              {describeFrequencyAutoSlots(values.frequency)}
            </div>
          </div>
          <div className="flex-row" style={{ gap: '0.4rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={() => handleApplyFrequencyAutoTimes(routineTimes)}
              title="Re-fill times automatically for the chosen Prescribed Frequency"
            >
              <Sparkles size={14} />
              <span>Auto-Select</span>
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={() => setEditingRoutine((v) => !v)}
            >
              <SlidersHorizontal size={14} />
              <span>{editingRoutine ? 'Hide Defaults' : 'Edit Routine Times'}</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={handleAddAdminTime}
              disabled={values.administrationTimes.length >= 12}
            >
              <Plus size={14} />
              <span>Add Time</span>
            </button>
          </div>
        </div>

        {/* One-Tap Routine Time Chips (Wake-up, Lunch, Dinner, Sleeping) */}
        <div className="routine-chip-row" role="group" aria-label="Default routine time presets">
          {ROUTINE_SLOTS.map((slot) => {
            const slotTime = routineTimes[slot.key] || slot.defaultTime;
            const active = values.administrationTimes.includes(slotTime);
            return (
              <button
                key={slot.key}
                type="button"
                className={`routine-chip ${active ? 'active' : ''}`}
                aria-pressed={active}
                onClick={() => handleToggleRoutineChip(slotTime)}
              >
                <Clock size={13} aria-hidden="true" />
                <span>{slot.shortLabel}</span>
                <span className="routine-chip-time">{formatTime12Hour(slotTime)}</span>
              </button>
            );
          })}
        </div>

        {routineSavedMsg && (
          <div className="text-sm" style={{ color: 'var(--success)', fontWeight: 600 }}>
            {routineSavedMsg}
          </div>
        )}

        {/* Inline Editor for User's Default Wake-up / Lunch / Dinner / Sleeping Times */}
        {editingRoutine && (
          <div className="routine-editor-box">
            <div className="flex-between" style={{ marginBottom: '0.55rem' }}>
              <strong style={{ fontSize: '0.88rem' }}>Default Daily Routine Times</strong>
              <span className="text-muted text-sm">Used to auto-select medicine schedules</span>
            </div>
            <div className="form-grid-2" style={{ gap: '0.65rem' }}>
              {ROUTINE_SLOTS.map((slot) => (
                <div key={slot.key} className="form-field">
                  <label className="form-label" htmlFor={`inline-rt-${slot.key}`}>
                    {slot.label}
                  </label>
                  <input
                    id={`inline-rt-${slot.key}`}
                    type="time"
                    className="input"
                    value={routineDraft[slot.key]}
                    onChange={(e) =>
                      setRoutineDraft((prev) => ({ ...prev, [slot.key]: e.target.value }))
                    }
                  />
                </div>
              ))}
            </div>
            <div className="flex-row mt-1" style={{ justifyContent: 'flex-end', gap: '0.5rem' }}>
              <button
                type="button"
                className="btn btn-secondary btn-xs"
                onClick={() => setEditingRoutine(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary btn-xs"
                disabled={savingRoutine}
                onClick={handleSaveDefaultRoutine}
              >
                <Save size={13} />
                <span>{savingRoutine ? 'Saving...' : 'Save & Apply'}</span>
              </button>
            </div>
          </div>
        )}

        {values.administrationTimes.length === 0 ? (
          <span className="field-hint">
            Tap any Wake-up, Lunch, Dinner, or Sleeping chip above—or click Add Time—to set
            reminder times.
          </span>
        ) : (
          <div className="form-stack" style={{ gap: '0.45rem' }}>
            {values.administrationTimes.map((timeVal, idx) => {
              const slotLabel = matchRoutineSlotLabel(timeVal, routineTimes);
              return (
                <div key={idx} className="flex-row" style={{ gap: '0.5rem' }}>
                  <input
                    aria-label={`Administration time ${idx + 1}`}
                    type="time"
                    className="input"
                    style={{ flex: 1 }}
                    value={timeVal}
                    onChange={(e) => handleAdminTimeChange(idx, e.target.value)}
                  />
                  {slotLabel && <span className="routine-slot-badge">{slotLabel}</span>}
                  <button
                    type="button"
                    className="btn btn-danger-outline btn-sm"
                    onClick={() => handleRemoveAdminTime(idx)}
                    aria-label={`Remove administration time ${idx + 1}`}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              );
            })}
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

      {/* Collapsible More Options (Generic Name, Route, Notes, Prescription Info) */}
      <div>
        <button
          type="button"
          className="more-options-toggle"
          aria-expanded={showMoreOptions}
          onClick={() => setShowMoreOptions((v) => !v)}
        >
          <span>
            More Options (Generic Name, Route, Notes &amp; Prescription Details)
          </span>
          {showMoreOptions ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
        </button>

        {showMoreOptions && (
          <div className="section-subcard form-stack mt-1">
            <div className="form-grid-2">
              <div className="form-field">
                <label htmlFor="med-generic" className="form-label">
                  Generic Name (Optional) {renderAiBadge('genericName')}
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

              <div className="form-field">
                <label htmlFor="med-route" className="form-label">
                  Route of Administration
                </label>
                <select
                  id="med-route"
                  name="administrationRoute"
                  className={`select ${fieldErrors.administrationRoute ? 'input-error' : ''}`}
                  value={values.administrationRoute}
                  onChange={handleChange}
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
                <label htmlFor="med-description" className="form-label">
                  Medicine Description (Optional)
                </label>
                <input
                  id="med-description"
                  name="description"
                  type="text"
                  className="input"
                  value={values.description}
                  onChange={handleChange}
                  placeholder="Tablet color, purpose, or notes"
                />
              </div>

              <div className="form-field">
                <label htmlFor="med-special" className="form-label">
                  Special Instructions (Optional)
                </label>
                <input
                  id="med-special"
                  name="specialInstructions"
                  type="text"
                  className="input"
                  value={values.specialInstructions}
                  onChange={handleChange}
                  placeholder="e.g., After breakfast, keep refrigerated"
                />
              </div>
            </div>

            <div className="divider">prescription reference (optional)</div>

            <div className="flex-between">
              <h3 style={{ margin: 0, fontSize: '0.94rem' }}>
                Prescription &amp; Doctor Information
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
                Requires pharmacist review at end date (prevents automatic completion after
                treatment end date)
              </span>
            </label>
          </div>
        )}
      </div>

      <label className="checkbox-label section-subcard" style={{ padding: '0.75rem 0.9rem' }}>
        <input
          type="checkbox"
          name="verifiedByPharmacist"
          checked={values.verifiedByPharmacist}
          onChange={handleChange}
        />
        <span>
          I confirm these medicine details and dosage instructions match a verified prescription or
          authorized clinical order. *
        </span>
      </label>
      {fieldErrors.verifiedByPharmacist && (
        <span className="field-error">{fieldErrors.verifiedByPharmacist}</span>
      )}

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
