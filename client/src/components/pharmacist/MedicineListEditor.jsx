import { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Edit3,
  Pill,
  Plus,
  QrCode,
  Save,
  Trash2,
} from 'lucide-react';
import { usePreferences } from '../../context/PreferencesContext';
import {
  ADMINISTRATION_ROUTES,
  formatTime12Hour,
  FREQUENCY_OPTIONS,
} from '../../utils/medicineValidation';
import {
  createEmptyListMedicineItem,
  DOSAGE_FORMS,
  FOOD_INSTRUCTIONS,
  getMedicineVerificationNotices,
  MAX_MEDICINES_PER_LIST,
  sanitizePharmacistMedicineItem,
  SHARE_EXPIRY_OPTIONS,
  validatePharmacistMedicineItem,
} from '../../utils/pharmacistListValidation';
import { getAutoTimesForFrequency, ROUTINE_SLOTS } from '../../utils/routineTimes';
import { AlertBanner } from '../common/AlertBanner';

export function MedicineListEditor({
  initialList = null,
  defaultPharmacyName = '',
  submitting = false,
  serverError = '',
  onSubmit,
  onCancel,
}) {
  const { routineTimes, t } = usePreferences();
  const isEditing = Boolean(initialList?.listId);

  const [step, setStep] = useState('edit'); // 'edit' | 'review'
  const [title, setTitle] = useState(initialList?.title || '');
  const [pharmacyName, setPharmacyName] = useState(
    initialList?.pharmacyName || defaultPharmacyName || ''
  );
  const [notes, setNotes] = useState(initialList?.notes || '');
  const [expiryHours, setExpiryHours] = useState(168);
  const [medicines, setMedicines] = useState(() =>
    Array.isArray(initialList?.medicines) && initialList.medicines.length > 0
      ? initialList.medicines.map((m, idx) => sanitizePharmacistMedicineItem(m, idx))
      : []
  );

  const [draft, setDraft] = useState(() => createEmptyListMedicineItem());
  const [editingIndex, setEditingIndex] = useState(null);
  const [draftErrors, setDraftErrors] = useState({});
  const [listError, setListError] = useState('');

  const handleDraftChange = (e) => {
    const { name, value } = e.target;
    setDraft((prev) => ({ ...prev, [name]: value }));
    if (draftErrors[name]) {
      setDraftErrors((prev) => ({ ...prev, [name]: '' }));
    }
  };

  const handleToggleRoutineTime = (slotTime) => {
    setDraft((prev) => {
      const exists = prev.administrationTimes.includes(slotTime);
      const next = exists
        ? prev.administrationTimes.filter((tVal) => tVal !== slotTime)
        : [...prev.administrationTimes, slotTime].sort();
      return { ...prev, administrationTimes: next };
    });
  };

  const handleAddCustomTime = () => {
    if (draft.administrationTimes.length >= 12) return;
    const unused = ROUTINE_SLOTS.map((s) => routineTimes[s.key] || s.defaultTime).find(
      (tVal) => !draft.administrationTimes.includes(tVal)
    );
    setDraft((prev) => ({
      ...prev,
      administrationTimes: [...prev.administrationTimes, unused || '20:00'],
    }));
  };

  const handleTimeChange = (idx, nextTime) => {
    setDraft((prev) => {
      const copy = [...prev.administrationTimes];
      copy[idx] = nextTime;
      return { ...prev, administrationTimes: copy };
    });
  };

  const handleRemoveTime = (idx) => {
    setDraft((prev) => ({
      ...prev,
      administrationTimes: prev.administrationTimes.filter((_, i) => i !== idx),
    }));
  };

  const handleCommitDraftToList = () => {
    setListError('');
    const errors = validatePharmacistMedicineItem(draft);
    if (Object.keys(errors).length > 0) {
      setDraftErrors(errors);
      return false;
    }

    const clean = sanitizePharmacistMedicineItem(draft, medicines.length);
    if (editingIndex !== null) {
      setMedicines((prev) => prev.map((item, idx) => (idx === editingIndex ? clean : item)));
      setEditingIndex(null);
    } else {
      if (medicines.length >= MAX_MEDICINES_PER_LIST) {
        setListError(`Maximum ${MAX_MEDICINES_PER_LIST} medicines per list.`);
        return false;
      }
      setMedicines((prev) => [...prev, clean]);
    }

    setDraft(createEmptyListMedicineItem());
    setDraftErrors({});
    return true;
  };

  const handleEditItem = (idx) => {
    setDraft({ ...medicines[idx] });
    setEditingIndex(idx);
    setDraftErrors({});
    setListError('');
  };

  const handleRemoveItem = (idx) => {
    setMedicines((prev) => prev.filter((_, i) => i !== idx));
    if (editingIndex === idx) {
      setEditingIndex(null);
      setDraft(createEmptyListMedicineItem());
    } else if (editingIndex !== null && idx < editingIndex) {
      setEditingIndex(editingIndex - 1);
    }
  };

  const handleProceedToReview = () => {
    setListError('');
    let finalList = [...medicines];

    // If user typed a medicine in the draft form but didn't click "Add Another Medicine" yet,
    // validate and include it smoothly so they don't lose work!
    if (draft.medicineName.trim()) {
      const errors = validatePharmacistMedicineItem(draft);
      if (Object.keys(errors).length > 0) {
        setDraftErrors(errors);
        return;
      }
      const clean = sanitizePharmacistMedicineItem(draft, finalList.length);
      if (editingIndex !== null) {
        finalList = finalList.map((item, idx) => (idx === editingIndex ? clean : item));
        setEditingIndex(null);
      } else {
        finalList.push(clean);
      }
      setMedicines(finalList);
      setDraft(createEmptyListMedicineItem());
      setDraftErrors({});
    }

    if (finalList.length === 0) {
      setListError(t('pharmacist.addAtLeastOneError'));
      return;
    }

    setStep('review');
  };

  const handleFinalSubmit = async () => {
    setListError('');
    if (medicines.length === 0) {
      setListError(t('pharmacist.addAtLeastOneError'));
      setStep('edit');
      return;
    }

    await onSubmit({
      title: title.trim() || 'Pharmacist Medicine List',
      pharmacyName: pharmacyName.trim(),
      notes: notes.trim(),
      medicines,
      expiryHours,
      generateShare: !isEditing,
    });
  };

  if (step === 'review') {
    return (
      <div className="form-stack">
        {(serverError || listError) && (
          <AlertBanner type="danger">{serverError || listError}</AlertBanner>
        )}

        <div className="section-subcard">
          <div className="flex-between" style={{ flexWrap: 'wrap', gap: '0.5rem' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '1.05rem' }}>
                {title.trim() || 'Pharmacist Medicine List'}
              </h3>
              <div className="text-muted text-sm">
                {pharmacyName ? `${pharmacyName} · ` : ''}
                {t('pharmacist.medicinesCount', { count: medicines.length })}
              </div>
            </div>
            <span className="badge badge-info">{t('pharmacist.reviewStepBadge')}</span>
          </div>
          {notes.trim() && (
            <p className="text-sm text-muted" style={{ margin: '0.5rem 0 0' }}>
              {notes.trim()}
            </p>
          )}
        </div>

        <div className="form-stack">
          {medicines.map((med, idx) => {
            const notices = getMedicineVerificationNotices(med);
            return (
              <div key={med.itemId || idx} className="pharm-med-card">
                <div className="flex-between" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
                  <div className="flex-row" style={{ gap: '0.45rem', flexWrap: 'wrap' }}>
                    <Pill size={16} color="var(--primary)" />
                    <strong>
                      {idx + 1}. {med.medicineName}
                    </strong>
                    {med.strength && <span className="badge badge-info">{med.strength}</span>}
                    {med.dosageForm && <span className="badge badge-neutral">{med.dosageForm}</span>}
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    onClick={() => {
                      handleEditItem(idx);
                      setStep('edit');
                    }}
                  >
                    <Edit3 size={13} />
                    <span>{t('medicines.edit')}</span>
                  </button>
                </div>

                <div className="pharm-med-meta-grid">
                  {med.genericName && (
                    <span>
                      <strong>Generic:</strong> {med.genericName}
                    </span>
                  )}
                  <span>
                    <strong>Route:</strong> {med.administrationRoute || 'Oral'}
                  </span>
                  {med.dosageInstructions && (
                    <span>
                      <strong>Dosage:</strong> {med.dosageInstructions}
                    </span>
                  )}
                  {med.frequency && (
                    <span>
                      <strong>Frequency:</strong>{' '}
                      {med.frequency === 'Custom' ? med.customFrequency : med.frequency}
                    </span>
                  )}
                  {med.duration && (
                    <span>
                      <strong>Duration:</strong> {med.duration}
                    </span>
                  )}
                  {med.foodInstruction && (
                    <span>
                      <strong>Food:</strong> {med.foodInstruction}
                    </span>
                  )}
                  {(med.startDate || med.endDate) && (
                    <span>
                      <strong>Dates:</strong> {med.startDate || '—'} → {med.endDate || 'Ongoing'}
                    </span>
                  )}
                </div>

                {med.administrationTimes?.length > 0 && (
                  <div className="med-time-highlight-row">
                    {med.administrationTimes.map((tVal) => (
                      <span key={tVal} className="med-time-highlight-chip">
                        <Clock size={12} />
                        <span>{formatTime12Hour(tVal)}</span>
                      </span>
                    ))}
                  </div>
                )}

                {med.specialInstructions && (
                  <div className="text-sm text-muted" style={{ marginTop: '0.35rem' }}>
                    {med.specialInstructions}
                  </div>
                )}

                {notices.length > 0 && (
                  <div className="pharm-missing-row">
                    <AlertTriangle size={13} />
                    <span>
                      {t('pharmacist.incompleteFieldsNote')}:{' '}
                      {notices.map((n) => n.label).join(' · ')}
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {!isEditing && (
          <div className="form-field">
            <label htmlFor="pharm-expiry-select" className="form-label">
              {t('pharmacist.expiryLabel')}
            </label>
            <select
              id="pharm-expiry-select"
              className="select"
              value={expiryHours}
              onChange={(e) => setExpiryHours(Number(e.target.value))}
            >
              {SHARE_EXPIRY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="form-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setStep('edit')}
            disabled={submitting}
          >
            <ArrowLeft size={15} />
            <span>{t('pharmacist.backToEdit')}</span>
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleFinalSubmit}
            disabled={submitting}
          >
            {isEditing ? <Save size={16} /> : <QrCode size={16} />}
            <span>
              {submitting
                ? t('common.saving')
                : isEditing
                  ? t('common.save')
                  : t('pharmacist.saveAndGenerate')}
            </span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="form-stack">
      {(serverError || listError) && (
        <AlertBanner type="danger">{serverError || listError}</AlertBanner>
      )}

      {/* List Details Header */}
      <div className="form-grid-2">
        <div className="form-field">
          <label htmlFor="pharm-list-title" className="form-label">
            {t('pharmacist.listTitleLabel')}
          </label>
          <input
            id="pharm-list-title"
            type="text"
            className="input"
            maxLength={140}
            placeholder="e.g., Morning & Evening Prescription List"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>

        <div className="form-field">
          <label htmlFor="pharm-pharmacy-name" className="form-label">
            {t('pharmacist.pharmacyNameLabel')}
          </label>
          <input
            id="pharm-pharmacy-name"
            type="text"
            className="input"
            maxLength={140}
            placeholder="e.g., City Care Pharmacy (optional)"
            value={pharmacyName}
            onChange={(e) => setPharmacyName(e.target.value)}
          />
        </div>
      </div>

      <div className="form-field">
        <label htmlFor="pharm-list-notes" className="form-label">
          {t('pharmacist.listNotesLabel')}
        </label>
        <input
          id="pharm-list-notes"
          type="text"
          className="input"
          maxLength={400}
          placeholder="Optional note for the patient (e.g., Complete full 7-day course)"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </div>

      {/* Added Medicines Cards */}
      {medicines.length > 0 && (
        <div className="form-stack">
          <div className="flex-between">
            <strong style={{ fontSize: '0.92rem' }}>
              {t('pharmacist.addedMedicinesHeading', { count: medicines.length })}
            </strong>
          </div>

          <div className="pharm-added-grid">
            {medicines.map((med, idx) => {
              const notices = getMedicineVerificationNotices(med);
              const isBeingEdited = editingIndex === idx;
              return (
                <div
                  key={med.itemId || idx}
                  className={`pharm-med-card compact ${isBeingEdited ? 'is-editing' : ''}`}
                >
                  <div className="flex-between" style={{ gap: '0.5rem' }}>
                    <div style={{ minWidth: 0 }}>
                      <div className="flex-row" style={{ gap: '0.35rem', flexWrap: 'wrap' }}>
                        <strong>{med.medicineName}</strong>
                        {med.strength && <span className="badge badge-info">{med.strength}</span>}
                      </div>
                      <div className="text-muted text-xs" style={{ marginTop: '0.2rem' }}>
                        {[
                          med.dosageForm,
                          med.dosageInstructions,
                          med.frequency === 'Custom' ? med.customFrequency : med.frequency,
                          med.duration,
                        ]
                          .filter(Boolean)
                          .join(' · ') || 'Basic entry — optional details not set'}
                      </div>
                      {med.administrationTimes?.length > 0 && (
                        <div className="text-xs" style={{ color: 'var(--primary)', marginTop: '0.2rem', fontWeight: 600 }}>
                          {med.administrationTimes.map(formatTime12Hour).join(', ')}
                        </div>
                      )}
                      {notices.length > 0 && (
                        <div className="text-xs" style={{ color: 'var(--warning)', marginTop: '0.2rem' }}>
                          {notices.length} optional/clinical field(s) left blank for verification
                        </div>
                      )}
                    </div>

                    <div className="flex-row" style={{ gap: '0.3rem', flexShrink: 0 }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-xs"
                        onClick={() => handleEditItem(idx)}
                        aria-label={`Edit ${med.medicineName}`}
                      >
                        <Edit3 size={13} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger-outline btn-xs"
                        onClick={() => handleRemoveItem(idx)}
                        aria-label={`Remove ${med.medicineName}`}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Single Medicine Entry Form (reuses Medi Reminder schema) */}
      <div className="section-subcard form-stack">
        <div className="flex-between" style={{ flexWrap: 'wrap', gap: '0.4rem' }}>
          <strong style={{ fontSize: '0.96rem' }}>
            {editingIndex !== null
              ? t('pharmacist.editingMedicineHeading', { index: editingIndex + 1 })
              : t('pharmacist.addMedicineHeading')}
          </strong>
          <span className="text-xs text-muted">{t('pharmacist.optionalFieldsHint')}</span>
        </div>

        <div className="form-grid-2">
          <div className="form-field">
            <label htmlFor="pl-med-name" className="form-label">
              Medicine Name *
            </label>
            <input
              id="pl-med-name"
              name="medicineName"
              type="text"
              className={`input ${draftErrors.medicineName ? 'input-error' : ''}`}
              placeholder="e.g., Amoxicillin"
              value={draft.medicineName}
              onChange={handleDraftChange}
            />
            {draftErrors.medicineName && (
              <span className="field-error">{draftErrors.medicineName}</span>
            )}
          </div>

          <div className="form-field">
            <label htmlFor="pl-med-generic" className="form-label">
              Generic Name (Optional)
            </label>
            <input
              id="pl-med-generic"
              name="genericName"
              type="text"
              className="input"
              placeholder="e.g., Amoxicillin Trihydrate"
              value={draft.genericName}
              onChange={handleDraftChange}
            />
          </div>
        </div>

        <div className="form-grid-3">
          <div className="form-field">
            <label htmlFor="pl-med-strength" className="form-label">
              Strength
            </label>
            <input
              id="pl-med-strength"
              name="strength"
              type="text"
              className="input"
              placeholder="e.g., 500 mg"
              value={draft.strength}
              onChange={handleDraftChange}
            />
          </div>

          <div className="form-field">
            <label htmlFor="pl-med-form" className="form-label">
              Dosage Form
            </label>
            <select
              id="pl-med-form"
              name="dosageForm"
              className="select"
              value={draft.dosageForm}
              onChange={handleDraftChange}
            >
              <option value="">Not specified</option>
              {DOSAGE_FORMS.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </div>

          <div className="form-field">
            <label htmlFor="pl-med-route" className="form-label">
              Route
            </label>
            <select
              id="pl-med-route"
              name="administrationRoute"
              className="select"
              value={draft.administrationRoute}
              onChange={handleDraftChange}
            >
              {ADMINISTRATION_ROUTES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="form-grid-2">
          <div className="form-field">
            <label htmlFor="pl-med-dosage" className="form-label">
              Dosage Instructions
            </label>
            <input
              id="pl-med-dosage"
              name="dosageInstructions"
              type="text"
              className="input"
              placeholder="e.g., Take 1 capsule"
              value={draft.dosageInstructions}
              onChange={handleDraftChange}
            />
          </div>

          <div className="form-field">
            <label htmlFor="pl-med-frequency" className="form-label">
              Frequency
            </label>
            <select
              id="pl-med-frequency"
              name="frequency"
              className="select"
              value={draft.frequency}
              onChange={(e) => {
                const nextFreq = e.target.value;
                setDraft((prev) => ({
                  ...prev,
                  frequency: nextFreq,
                  administrationTimes:
                    prev.administrationTimes.length === 0 && nextFreq
                      ? getAutoTimesForFrequency(nextFreq, routineTimes)
                      : prev.administrationTimes,
                }));
              }}
            >
              <option value="">Not specified</option>
              {FREQUENCY_OPTIONS.map((freq) => (
                <option key={freq} value={freq}>
                  {freq}
                </option>
              ))}
            </select>
          </div>
        </div>

        {draft.frequency === 'Custom' && (
          <div className="form-field">
            <label htmlFor="pl-med-customFreq" className="form-label">
              Custom Frequency *
            </label>
            <input
              id="pl-med-customFreq"
              name="customFrequency"
              type="text"
              className={`input ${draftErrors.customFrequency ? 'input-error' : ''}`}
              placeholder="e.g., Every alternate morning"
              value={draft.customFrequency}
              onChange={handleDraftChange}
            />
            {draftErrors.customFrequency && (
              <span className="field-error">{draftErrors.customFrequency}</span>
            )}
          </div>
        )}

        {/* Administration Times */}
        <div className="form-field">
          <div className="flex-between" style={{ gap: '0.4rem', flexWrap: 'wrap' }}>
            <span className="form-label">Administration Times (Optional)</span>
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={handleAddCustomTime}
              disabled={draft.administrationTimes.length >= 12}
            >
              <Plus size={13} />
              <span>Add Time</span>
            </button>
          </div>

          <div className="routine-chip-row">
            {ROUTINE_SLOTS.map((slot) => {
              const slotTime = routineTimes[slot.key] || slot.defaultTime;
              const active = draft.administrationTimes.includes(slotTime);
              return (
                <button
                  key={slot.key}
                  type="button"
                  className={`routine-chip ${active ? 'active' : ''}`}
                  aria-pressed={active}
                  onClick={() => handleToggleRoutineTime(slotTime)}
                >
                  <Clock size={12} />
                  <span>{slot.shortLabel}</span>
                  <span className="routine-chip-time">{formatTime12Hour(slotTime)}</span>
                </button>
              );
            })}
          </div>

          {draft.administrationTimes.length > 0 && (
            <div className="form-grid-2" style={{ gap: '0.45rem', marginTop: '0.35rem' }}>
              {draft.administrationTimes.map((timeVal, idx) => (
                <div key={idx} className="flex-row" style={{ gap: '0.4rem' }}>
                  <input
                    type="time"
                    className="input"
                    aria-label={`Medicine time ${idx + 1}`}
                    value={timeVal}
                    onChange={(e) => handleTimeChange(idx, e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn btn-danger-outline btn-xs"
                    onClick={() => handleRemoveTime(idx)}
                    aria-label={`Remove time ${idx + 1}`}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="form-grid-3">
          <div className="form-field">
            <label htmlFor="pl-med-duration" className="form-label">
              Duration
            </label>
            <input
              id="pl-med-duration"
              name="duration"
              type="text"
              className="input"
              placeholder="e.g., 7 days, 2 weeks"
              value={draft.duration}
              onChange={handleDraftChange}
            />
          </div>

          <div className="form-field">
            <label htmlFor="pl-med-start" className="form-label">
              Start Date
            </label>
            <input
              id="pl-med-start"
              name="startDate"
              type="date"
              className={`input ${draftErrors.startDate ? 'input-error' : ''}`}
              value={draft.startDate}
              onChange={handleDraftChange}
            />
            {draftErrors.startDate && <span className="field-error">{draftErrors.startDate}</span>}
          </div>

          <div className="form-field">
            <label htmlFor="pl-med-end" className="form-label">
              End Date
            </label>
            <input
              id="pl-med-end"
              name="endDate"
              type="date"
              className={`input ${draftErrors.endDate ? 'input-error' : ''}`}
              value={draft.endDate}
              onChange={handleDraftChange}
            />
            {draftErrors.endDate && <span className="field-error">{draftErrors.endDate}</span>}
          </div>
        </div>

        <div className="form-grid-2">
          <div className="form-field">
            <label htmlFor="pl-med-food" className="form-label">
              Before / After Food
            </label>
            <select
              id="pl-med-food"
              name="foodInstruction"
              className="select"
              value={draft.foodInstruction}
              onChange={handleDraftChange}
            >
              {FOOD_INSTRUCTIONS.map((opt) => (
                <option key={opt || 'none'} value={opt}>
                  {opt || 'Not specified'}
                </option>
              ))}
            </select>
          </div>

          <div className="form-field">
            <label htmlFor="pl-med-special" className="form-label">
              Additional Instructions
            </label>
            <input
              id="pl-med-special"
              name="specialInstructions"
              type="text"
              className="input"
              placeholder="e.g., Avoid dairy 2 hours before/after"
              value={draft.specialInstructions}
              onChange={handleDraftChange}
            />
          </div>
        </div>

        <div className="flex-row" style={{ justifyContent: 'flex-end', gap: '0.5rem' }}>
          {editingIndex !== null && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setEditingIndex(null);
                setDraft(createEmptyListMedicineItem());
                setDraftErrors({});
              }}
            >
              {t('common.cancel')}
            </button>
          )}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleCommitDraftToList}
          >
            <Plus size={15} />
            <span>
              {editingIndex !== null
                ? t('pharmacist.updateItemBtn')
                : t('pharmacist.addAnotherBtn')}
            </span>
          </button>
        </div>
      </div>

      {/* Bottom Wizard Actions */}
      <div className="form-actions">
        {onCancel && (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onCancel}
            disabled={submitting}
          >
            {t('common.cancel')}
          </button>
        )}
        <button
          type="button"
          className="btn btn-primary"
          onClick={handleProceedToReview}
          disabled={submitting}
        >
          <CheckCircle2 size={16} />
          <span>{t('pharmacist.reviewListBtn')}</span>
        </button>
      </div>
    </div>
  );
}
