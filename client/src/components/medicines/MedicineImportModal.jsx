import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Edit3,
  Keyboard,
  Loader2,
  Pill,
  Plus,
  QrCode,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { usePreferences } from '../../context/PreferencesContext';
import { useAuth } from '../../hooks/useAuth';
import { createMedicineSchedule } from '../../services/medicineScheduleService';
import { createMedicineRecord, fetchMedicinesForPatient } from '../../services/medicineService';
import { resolveSharedMedicineList } from '../../services/pharmacistListService';
import {
  ADMINISTRATION_ROUTES,
  formatTime12Hour,
  FREQUENCY_OPTIONS,
  getBrowserTimezone,
} from '../../utils/medicineValidation';
import {
  buildExistingMedicinePayloadFromImport,
  DOSAGE_FORMS,
  findDuplicateActiveMedicine,
  FOOD_INSTRUCTIONS,
  getMedicineVerificationNotices,
  isValidSixDigitCode,
  parseScannedQrPayload,
  sanitizePharmacistMedicineItem,
  validateImportedMedicineBeforeSave,
} from '../../utils/pharmacistListValidation';
import { ROUTINE_SLOTS } from '../../utils/routineTimes';
import { AlertBanner } from '../common/AlertBanner';
import { Modal } from '../common/Modal';
import { QrCodeScanner } from './QrCodeScanner';
import { SixDigitCodeInput } from './SixDigitCodeInput';

export function MedicineImportModal({
  open,
  initialToken = '',
  initialCode = '',
  onClose,
  onImported,
}) {
  const { firebaseUser } = useAuth();
  const { routineTimes, t } = usePreferences();

  // 'choose' | 'scan' | 'code' | 'review' | 'success'
  const [stage, setStage] = useState('choose');
  const [sixDigitCode, setSixDigitCode] = useState('');
  const [resolving, setResolving] = useState(false);
  const [resolveError, setResolveError] = useState('');

  const [importMeta, setImportMeta] = useState(null);
  const [items, setItems] = useState([]);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [editingItemId, setEditingItemId] = useState(null);
  const [itemErrors, setItemErrors] = useState({});
  const [existingMedicines, setExistingMedicines] = useState([]);
  const [userConfirmedReview, setUserConfirmedReview] = useState(false);

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [importResult, setImportResult] = useState(null);
  const submittingRef = useRef(false);

  const resetAll = useCallback(() => {
    setStage('choose');
    setSixDigitCode('');
    setResolving(false);
    setResolveError('');
    setImportMeta(null);
    setItems([]);
    setSelectedIds(new Set());
    setEditingItemId(null);
    setItemErrors({});
    setUserConfirmedReview(false);
    setSaving(false);
    setSaveError('');
    setImportResult(null);
    submittingRef.current = false;
  }, []);

  const handleResolveCredential = useCallback(
    async ({ code = '', token = '' }) => {
      if (resolving) return;
      setResolveError('');
      setResolving(true);
      try {
        const [res, existingMeds] = await Promise.all([
          resolveSharedMedicineList({ code, token }),
          firebaseUser?.uid
            ? fetchMedicinesForPatient(firebaseUser.uid, { forceRefresh: true }).catch(() => [])
            : Promise.resolve([]),
        ]);

        const listData = res?.importList;
        if (!listData || !Array.isArray(listData.medicines) || listData.medicines.length === 0) {
          throw new Error('This medicine list does not contain any medicines to import.');
        }

        const sanitizedItems = listData.medicines.map((m, idx) =>
          sanitizePharmacistMedicineItem(m, idx)
        );
        setExistingMedicines(existingMeds);
        setImportMeta({
          title: listData.title,
          notes: listData.notes,
          pharmacyName: listData.pharmacyName,
          sharedByLabel: listData.sharedByLabel,
          expiresAt: listData.expiresAt,
          verificationNotice: listData.verificationNotice,
        });
        setItems(sanitizedItems);

        // Pre-select non-duplicate items; leave detected duplicates unchecked so existing meds aren't duplicated
        const initialSelected = new Set();
        for (const item of sanitizedItems) {
          if (!findDuplicateActiveMedicine(item, existingMeds)) {
            initialSelected.add(item.itemId);
          }
        }
        setSelectedIds(initialSelected);
        setEditingItemId(null);
        setItemErrors({});
        setUserConfirmedReview(false);
        setSaveError('');
        setStage('review');
      } catch (err) {
        setResolveError(err?.message || 'Unable to validate this medicine code.');
      } finally {
        setResolving(false);
      }
    },
    [firebaseUser?.uid, resolving]
  );

  // Initialize modal & auto-resolve if opened from QR link (?importToken=...)
  useEffect(() => {
    if (!open) {
      resetAll();
      return;
    }

    if (initialToken) {
      setStage('code');
      handleResolveCredential({ token: initialToken });
    } else if (initialCode && isValidSixDigitCode(initialCode)) {
      setSixDigitCode(initialCode);
      setStage('code');
      handleResolveCredential({ code: initialCode });
    } else {
      setStage('choose');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialToken, initialCode]);

  const handleQrDetected = (rawText) => {
    const parsed = parseScannedQrPayload(rawText);
    if (parsed.type === 'token') {
      handleResolveCredential({ token: parsed.value });
    } else if (parsed.type === 'code') {
      setSixDigitCode(parsed.value);
      handleResolveCredential({ code: parsed.value });
    } else {
      setResolveError(t('import.invalidQrError'));
      setStage('code');
    }
  };

  const handleValidateSixDigit = (codeOverride = null) => {
    const target = String(codeOverride ?? sixDigitCode).trim();
    if (!isValidSixDigitCode(target)) {
      setResolveError(t('import.sixDigitFormatError'));
      return;
    }
    handleResolveCredential({ code: target });
  };

  const toggleSelectItem = (itemId) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) {
        next.delete(itemId);
      } else {
        next.add(itemId);
      }
      return next;
    });
  };

  const handleUpdateItemField = (itemId, field, value) => {
    setItems((prev) =>
      prev.map((item) => (item.itemId === itemId ? { ...item, [field]: value } : item))
    );
    setItemErrors((prev) => {
      if (!prev[itemId]?.[field]) return prev;
      return {
        ...prev,
        [itemId]: { ...prev[itemId], [field]: '' },
      };
    });
  };

  const handleToggleItemRoutineTime = (itemId, slotTime) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.itemId !== itemId) return item;
        const curr = Array.isArray(item.administrationTimes) ? item.administrationTimes : [];
        const next = curr.includes(slotTime)
          ? curr.filter((x) => x !== slotTime)
          : [...curr, slotTime].sort();
        return { ...item, administrationTimes: next };
      })
    );
  };

  const handleAddItemCustomTime = (itemId) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.itemId !== itemId) return item;
        const curr = Array.isArray(item.administrationTimes) ? item.administrationTimes : [];
        if (curr.length >= 12) return item;
        const unused = ROUTINE_SLOTS.map((s) => routineTimes[s.key] || s.defaultTime).find(
          (tVal) => !curr.includes(tVal)
        );
        return { ...item, administrationTimes: [...curr, unused || '20:00'] };
      })
    );
  };

  const handleRemoveItem = (itemId) => {
    setItems((prev) => prev.filter((item) => item.itemId !== itemId));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(itemId);
      return next;
    });
    if (editingItemId === itemId) {
      setEditingItemId(null);
    }
  };

  const selectedItems = useMemo(
    () => items.filter((item) => selectedIds.has(item.itemId)),
    [items, selectedIds]
  );

  const handleAddSelectedMedicines = async () => {
    if (submittingRef.current || saving) return;
    setSaveError('');

    if (!firebaseUser?.uid) {
      setSaveError('Please sign in to save imported medicines.');
      return;
    }

    if (selectedItems.length === 0) {
      setSaveError(t('import.selectAtLeastOneError'));
      return;
    }

    if (!userConfirmedReview) {
      setSaveError(t('import.confirmReviewRequiredError'));
      return;
    }

    // Validate all selected medicines strictly (never invent missing fields)
    const validationMap = {};
    let firstInvalidId = null;
    for (const item of selectedItems) {
      const errs = validateImportedMedicineBeforeSave(item);
      if (Object.keys(errs).length > 0) {
        validationMap[item.itemId] = errs;
        if (!firstInvalidId) firstInvalidId = item.itemId;
      }
    }

    if (firstInvalidId) {
      setItemErrors(validationMap);
      setEditingItemId(firstInvalidId);
      setSaveError(t('import.completeMissingFieldsError'));
      return;
    }

    submittingRef.current = true;
    setSaving(true);

    try {
      // Fresh duplicate check right before writing so accidental double imports don't duplicate
      const freshExisting = await fetchMedicinesForPatient(firebaseUser.uid, {
        forceRefresh: true,
      }).catch(() => existingMedicines);

      const added = [];
      const skippedDuplicates = [];
      const localTracked = [...freshExisting];

      for (const item of selectedItems) {
        if (findDuplicateActiveMedicine(item, localTracked)) {
          skippedDuplicates.push(item.medicineName);
          continue;
        }

        const medFormValues = buildExistingMedicinePayloadFromImport(item, firebaseUser.uid);
        const createdMed = await createMedicineRecord({
          formValues: medFormValues,
          pharmacistId: firebaseUser.uid,
          createdBy: firebaseUser.uid,
          canManagePrescriptions: true,
        });

        localTracked.push({ ...createdMed, status: 'active' });

        if (medFormValues.administrationTimes.length > 0) {
          await createMedicineSchedule({
            medicine: createdMed,
            formValues: {
              frequency: medFormValues.frequency,
              customFrequency: medFormValues.customFrequency,
              scheduledTimes: medFormValues.administrationTimes,
              daysOfWeek: [],
              startDate: medFormValues.startDate,
              endDate: medFormValues.endDate,
              dosageInstructions: medFormValues.dosageInstructions,
              timezone: getBrowserTimezone(),
              instructions: medFormValues.specialInstructions,
              requiresPharmacistReview: false,
            },
            existingSchedules: [],
            createdBy: firebaseUser.uid,
          }).catch(() => {
            // Medicine record is saved safely even if schedule creation hits a transient error
          });
        }

        added.push(createdMed);
      }

      setImportResult({
        addedCount: added.length,
        addedNames: added.map((m) => m.medicineName),
        skippedDuplicates,
      });
      setStage('success');
      onImported?.({ addedCount: added.length, skippedDuplicates });
    } catch (err) {
      setSaveError(err?.message || 'Could not save imported medicines. Please try again.');
    } finally {
      setSaving(false);
      submittingRef.current = false;
    }
  };

  return (
    <Modal
      open={open}
      title={t('import.modalTitle')}
      onClose={() => {
        if (saving) return;
        onClose?.();
      }}
      wide={stage === 'review'}
    >
      <div className="form-stack">
        {/* Stage 1: Entry Choice (Scan QR Code / Enter 6-Digit Code) */}
        {stage === 'choose' && (
          <>
            <p className="text-muted text-sm" style={{ margin: 0 }}>
              {t('import.chooseSubtitle')}
            </p>

            {resolveError && <AlertBanner type="danger">{resolveError}</AlertBanner>}

            <div className="import-method-grid">
              <button
                type="button"
                className="import-method-card"
                onClick={() => {
                  setResolveError('');
                  setStage('scan');
                }}
              >
                <span className="import-method-icon qr">
                  <QrCode size={26} />
                </span>
                <strong>{t('import.scanQrBtn')}</strong>
                <span className="text-muted text-xs">{t('import.scanQrDesc')}</span>
              </button>

              <button
                type="button"
                className="import-method-card"
                onClick={() => {
                  setResolveError('');
                  setStage('code');
                }}
              >
                <span className="import-method-icon code">
                  <Keyboard size={26} />
                </span>
                <strong>{t('import.enterCodeBtn')}</strong>
                <span className="text-muted text-xs">{t('import.enterCodeDesc')}</span>
              </button>
            </div>
          </>
        )}

        {/* Stage 1A: Live Camera QR Scanner */}
        {stage === 'scan' && (
          <>
            <div className="flex-between" style={{ gap: '0.5rem' }}>
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={() => setStage('choose')}
              >
                <ArrowLeft size={14} />
                <span>{t('import.backOptions')}</span>
              </button>
              <span className="badge badge-info">{t('import.scanQrBtn')}</span>
            </div>

            {resolving ? (
              <div className="location-modal-loading" style={{ padding: '2rem 0' }}>
                <Loader2 size={26} className="spin" />
                <strong>{t('import.validatingCode')}</strong>
              </div>
            ) : (
              <QrCodeScanner
                onDetected={handleQrDetected}
                onSwitchToManual={() => setStage('code')}
              />
            )}
          </>
        )}

        {/* Stage 1B: 6-Digit Numeric Code Entry */}
        {stage === 'code' && (
          <>
            <div className="flex-between" style={{ gap: '0.5rem' }}>
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={() => {
                  setResolveError('');
                  setStage('choose');
                }}
                disabled={resolving}
              >
                <ArrowLeft size={14} />
                <span>{t('import.backOptions')}</span>
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={() => {
                  setResolveError('');
                  setStage('scan');
                }}
                disabled={resolving}
              >
                <QrCode size={14} />
                <span>{t('import.scanQrBtn')}</span>
              </button>
            </div>

            {resolveError && <AlertBanner type="danger">{resolveError}</AlertBanner>}

            {resolving ? (
              <div className="location-modal-loading" style={{ padding: '2rem 0' }}>
                <Loader2 size={26} className="spin" />
                <strong>{t('import.validatingCode')}</strong>
              </div>
            ) : (
              <div className="import-code-panel">
                <h3 style={{ margin: '0 0 0.35rem', fontSize: '1.02rem' }}>
                  {t('import.enterSixDigitHeading')}
                </h3>
                <p className="text-muted text-sm" style={{ margin: '0 0 1.15rem' }}>
                  {t('import.enterSixDigitHint')}
                </p>

                <SixDigitCodeInput
                  value={sixDigitCode}
                  onChange={(val) => {
                    setSixDigitCode(val);
                    if (resolveError) setResolveError('');
                  }}
                  onComplete={(completed) => handleValidateSixDigit(completed)}
                  disabled={resolving}
                />

                <div className="form-actions" style={{ justifyContent: 'center', marginTop: '1.25rem' }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={!isValidSixDigitCode(sixDigitCode) || resolving}
                    onClick={() => handleValidateSixDigit()}
                  >
                    <CheckCircle2 size={16} />
                    <span>{t('import.validateCodeBtn')}</span>
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        {/* Stage 2: Review, Edit & Confirm Imported Medicines */}
        {stage === 'review' && (
          <>
            <div className="import-review-header">
              <div>
                <h3 style={{ margin: 0, fontSize: '1.05rem' }}>
                  {importMeta?.title || 'Shared Medicine List'}
                </h3>
                <div className="text-muted text-xs" style={{ marginTop: '0.2rem' }}>
                  {importMeta?.pharmacyName ? `${importMeta.pharmacyName} · ` : ''}
                  {t('import.sharedBy', { name: importMeta?.sharedByLabel || 'Pharmacist' })} ·{' '}
                  {t('pharmacist.medicinesCount', { count: items.length })}
                </div>
                {importMeta?.notes && (
                  <p className="text-sm text-muted" style={{ margin: '0.35rem 0 0' }}>
                    {importMeta.notes}
                  </p>
                )}
              </div>

              <div className="flex-row" style={{ gap: '0.4rem' }}>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={() =>
                    setSelectedIds(
                      selectedIds.size === items.length
                        ? new Set()
                        : new Set(items.map((i) => i.itemId))
                    )
                  }
                >
                  {selectedIds.size === items.length
                    ? t('import.deselectAll')
                    : t('import.selectAll')}
                </button>
              </div>
            </div>

            {/* Critical Clinical Safety Banner */}
            <AlertBanner type="warning">
              <div className="flex-row" style={{ alignItems: 'flex-start', gap: '0.5rem' }}>
                <ShieldAlert size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
                <span>{t('import.safetyBanner')}</span>
              </div>
            </AlertBanner>

            {saveError && <AlertBanner type="danger">{saveError}</AlertBanner>}

            {items.length === 0 ? (
              <div className="empty-state">
                <p style={{ margin: 0 }}>{t('import.allRemovedText')}</p>
              </div>
            ) : (
              <div className="form-stack">
                {items.map((item) => {
                  const isSelected = selectedIds.has(item.itemId);
                  const isEditing = editingItemId === item.itemId;
                  const notices = getMedicineVerificationNotices(item);
                  const duplicateMatch = findDuplicateActiveMedicine(item, existingMedicines);
                  const errs = itemErrors[item.itemId] || {};

                  return (
                    <article
                      key={item.itemId}
                      className={`import-med-card ${isSelected ? 'is-selected' : ''} ${
                        Object.keys(errs).length > 0 ? 'has-errors' : ''
                      }`}
                    >
                      <div className="flex-between" style={{ gap: '0.6rem', alignItems: 'flex-start' }}>
                        <label className="import-select-label">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSelectItem(item.itemId)}
                            aria-label={`Select ${item.medicineName}`}
                          />
                          <div>
                            <div className="flex-row" style={{ gap: '0.4rem', flexWrap: 'wrap' }}>
                              <Pill size={15} color="var(--primary)" />
                              <strong>{item.medicineName}</strong>
                              {item.strength ? (
                                <span className="badge badge-info">{item.strength}</span>
                              ) : (
                                <span className="badge badge-warning">Strength needed</span>
                              )}
                              {item.dosageForm && (
                                <span className="badge badge-neutral">{item.dosageForm}</span>
                              )}
                              {duplicateMatch && (
                                <span className="badge badge-warning">
                                  {t('import.duplicateBadge')}
                                </span>
                              )}
                            </div>
                          </div>
                        </label>

                        <div className="flex-row" style={{ gap: '0.35rem', flexShrink: 0 }}>
                          <button
                            type="button"
                            className="btn btn-secondary btn-xs"
                            onClick={() =>
                              setEditingItemId((curr) => (curr === item.itemId ? null : item.itemId))
                            }
                          >
                            <Edit3 size={13} />
                            <span>{isEditing ? t('import.doneEditing') : t('medicines.edit')}</span>
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger-outline btn-xs"
                            onClick={() => handleRemoveItem(item.itemId)}
                            aria-label={`Remove ${item.medicineName}`}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>

                      {!isEditing ? (
                        <>
                          <div className="pharm-med-meta-grid">
                            {item.genericName && (
                              <span>
                                <strong>Generic:</strong> {item.genericName}
                              </span>
                            )}
                            <span>
                              <strong>Route:</strong> {item.administrationRoute || 'Oral'}
                            </span>
                            <span>
                              <strong>Dosage:</strong>{' '}
                              {item.dosageInstructions || (
                                <em className="text-warning">Not provided — edit to confirm</em>
                              )}
                            </span>
                            <span>
                              <strong>Frequency:</strong>{' '}
                              {item.frequency ? (
                                item.frequency === 'Custom' ? (
                                  item.customFrequency
                                ) : (
                                  item.frequency
                                )
                              ) : (
                                <em className="text-warning">Not specified — edit to confirm</em>
                              )}
                            </span>
                            {item.duration && (
                              <span>
                                <strong>Duration:</strong> {item.duration}
                              </span>
                            )}
                            {item.foodInstruction && (
                              <span>
                                <strong>Food:</strong> {item.foodInstruction}
                              </span>
                            )}
                            <span>
                              <strong>Start Date:</strong>{' '}
                              {item.startDate || (
                                <em className="text-warning">Not set — edit to confirm</em>
                              )}
                              {item.endDate ? ` → ${item.endDate}` : ''}
                            </span>
                          </div>

                          {item.administrationTimes?.length > 0 && (
                            <div className="med-time-highlight-row">
                              {item.administrationTimes.map((tVal) => (
                                <span key={tVal} className="med-time-highlight-chip">
                                  <Clock size={12} />
                                  <span>{formatTime12Hour(tVal)}</span>
                                </span>
                              ))}
                            </div>
                          )}

                          {item.specialInstructions && (
                            <div className="text-sm text-muted" style={{ marginTop: '0.35rem' }}>
                              {item.specialInstructions}
                            </div>
                          )}

                          {notices.length > 0 && (
                            <div className="pharm-missing-row">
                              <AlertTriangle size={13} />
                              <span>
                                {t('import.needsVerificationPrefix')}:{' '}
                                {notices.map((n) => n.label).join(' · ')}
                              </span>
                            </div>
                          )}
                        </>
                      ) : (
                        <div className="import-inline-editor form-stack">
                          <div className="form-grid-2">
                            <div className="form-field">
                              <label className="form-label">Medicine Name *</label>
                              <input
                                type="text"
                                className={`input ${errs.medicineName ? 'input-error' : ''}`}
                                value={item.medicineName}
                                onChange={(e) =>
                                  handleUpdateItemField(item.itemId, 'medicineName', e.target.value)
                                }
                              />
                              {errs.medicineName && (
                                <span className="field-error">{errs.medicineName}</span>
                              )}
                            </div>

                            <div className="form-field">
                              <label className="form-label">Generic Name</label>
                              <input
                                type="text"
                                className="input"
                                value={item.genericName}
                                onChange={(e) =>
                                  handleUpdateItemField(item.itemId, 'genericName', e.target.value)
                                }
                              />
                            </div>
                          </div>

                          <div className="form-grid-3">
                            <div className="form-field">
                              <label className="form-label">Strength *</label>
                              <input
                                type="text"
                                className={`input ${errs.strength ? 'input-error' : ''}`}
                                placeholder="e.g., 500 mg"
                                value={item.strength}
                                onChange={(e) =>
                                  handleUpdateItemField(item.itemId, 'strength', e.target.value)
                                }
                              />
                              {errs.strength && <span className="field-error">{errs.strength}</span>}
                            </div>

                            <div className="form-field">
                              <label className="form-label">Dosage Form</label>
                              <select
                                className="select"
                                value={item.dosageForm}
                                onChange={(e) =>
                                  handleUpdateItemField(item.itemId, 'dosageForm', e.target.value)
                                }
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
                              <label className="form-label">Route</label>
                              <select
                                className="select"
                                value={item.administrationRoute}
                                onChange={(e) =>
                                  handleUpdateItemField(
                                    item.itemId,
                                    'administrationRoute',
                                    e.target.value
                                  )
                                }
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
                              <label className="form-label">Dosage Instructions *</label>
                              <input
                                type="text"
                                className={`input ${errs.dosageInstructions ? 'input-error' : ''}`}
                                placeholder="e.g., Take 1 tablet after meal"
                                value={item.dosageInstructions}
                                onChange={(e) =>
                                  handleUpdateItemField(
                                    item.itemId,
                                    'dosageInstructions',
                                    e.target.value
                                  )
                                }
                              />
                              {errs.dosageInstructions && (
                                <span className="field-error">{errs.dosageInstructions}</span>
                              )}
                            </div>

                            <div className="form-field">
                              <label className="form-label">Frequency *</label>
                              <select
                                className={`select ${errs.frequency ? 'input-error' : ''}`}
                                value={item.frequency}
                                onChange={(e) =>
                                  handleUpdateItemField(item.itemId, 'frequency', e.target.value)
                                }
                              >
                                <option value="">Select confirmed frequency...</option>
                                {FREQUENCY_OPTIONS.map((freq) => (
                                  <option key={freq} value={freq}>
                                    {freq}
                                  </option>
                                ))}
                              </select>
                              {errs.frequency && (
                                <span className="field-error">{errs.frequency}</span>
                              )}
                            </div>
                          </div>

                          {item.frequency === 'Custom' && (
                            <div className="form-field">
                              <label className="form-label">Custom Frequency *</label>
                              <input
                                type="text"
                                className={`input ${errs.customFrequency ? 'input-error' : ''}`}
                                value={item.customFrequency}
                                onChange={(e) =>
                                  handleUpdateItemField(
                                    item.itemId,
                                    'customFrequency',
                                    e.target.value
                                  )
                                }
                              />
                              {errs.customFrequency && (
                                <span className="field-error">{errs.customFrequency}</span>
                              )}
                            </div>
                          )}

                          {/* Administration Times */}
                          <div className="form-field">
                            <div className="flex-between" style={{ gap: '0.4rem' }}>
                              <span className="form-label">Reminder Times</span>
                              <button
                                type="button"
                                className="btn btn-secondary btn-xs"
                                onClick={() => handleAddItemCustomTime(item.itemId)}
                              >
                                <Plus size={12} />
                                <span>Add Time</span>
                              </button>
                            </div>

                            <div className="routine-chip-row">
                              {ROUTINE_SLOTS.map((slot) => {
                                const slotTime = routineTimes[slot.key] || slot.defaultTime;
                                const active = (item.administrationTimes || []).includes(slotTime);
                                return (
                                  <button
                                    key={slot.key}
                                    type="button"
                                    className={`routine-chip ${active ? 'active' : ''}`}
                                    onClick={() =>
                                      handleToggleItemRoutineTime(item.itemId, slotTime)
                                    }
                                  >
                                    <Clock size={12} />
                                    <span>{slot.shortLabel}</span>
                                    <span className="routine-chip-time">
                                      {formatTime12Hour(slotTime)}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>

                            {(item.administrationTimes || []).length > 0 && (
                              <div className="form-grid-2" style={{ gap: '0.4rem', marginTop: '0.35rem' }}>
                                {item.administrationTimes.map((tVal, tIdx) => (
                                  <div key={tIdx} className="flex-row" style={{ gap: '0.35rem' }}>
                                    <input
                                      type="time"
                                      className="input"
                                      value={tVal}
                                      onChange={(e) => {
                                        const nextTimes = [...item.administrationTimes];
                                        nextTimes[tIdx] = e.target.value;
                                        handleUpdateItemField(
                                          item.itemId,
                                          'administrationTimes',
                                          nextTimes
                                        );
                                      }}
                                    />
                                    <button
                                      type="button"
                                      className="btn btn-danger-outline btn-xs"
                                      onClick={() =>
                                        handleUpdateItemField(
                                          item.itemId,
                                          'administrationTimes',
                                          item.administrationTimes.filter((_, i) => i !== tIdx)
                                        )
                                      }
                                    >
                                      <Trash2 size={12} />
                                    </button>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>

                          <div className="form-grid-3">
                            <div className="form-field">
                              <label className="form-label">Duration</label>
                              <input
                                type="text"
                                className="input"
                                placeholder="e.g., 7 days"
                                value={item.duration}
                                onChange={(e) =>
                                  handleUpdateItemField(item.itemId, 'duration', e.target.value)
                                }
                              />
                            </div>
                            <div className="form-field">
                              <label className="form-label">Start Date *</label>
                              <input
                                type="date"
                                className={`input ${errs.startDate ? 'input-error' : ''}`}
                                value={item.startDate}
                                onChange={(e) =>
                                  handleUpdateItemField(item.itemId, 'startDate', e.target.value)
                                }
                              />
                              {errs.startDate && (
                                <span className="field-error">{errs.startDate}</span>
                              )}
                            </div>
                            <div className="form-field">
                              <label className="form-label">End Date</label>
                              <input
                                type="date"
                                className={`input ${errs.endDate ? 'input-error' : ''}`}
                                value={item.endDate}
                                onChange={(e) =>
                                  handleUpdateItemField(item.itemId, 'endDate', e.target.value)
                                }
                              />
                              {errs.endDate && <span className="field-error">{errs.endDate}</span>}
                            </div>
                          </div>

                          <div className="form-grid-2">
                            <div className="form-field">
                              <label className="form-label">Before / After Food</label>
                              <select
                                className="select"
                                value={item.foodInstruction}
                                onChange={(e) =>
                                  handleUpdateItemField(
                                    item.itemId,
                                    'foodInstruction',
                                    e.target.value
                                  )
                                }
                              >
                                {FOOD_INSTRUCTIONS.map((opt) => (
                                  <option key={opt || 'none'} value={opt}>
                                    {opt || 'Not specified'}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div className="form-field">
                              <label className="form-label">Additional Instructions</label>
                              <input
                                type="text"
                                className="input"
                                value={item.specialInstructions}
                                onChange={(e) =>
                                  handleUpdateItemField(
                                    item.itemId,
                                    'specialInstructions',
                                    e.target.value
                                  )
                                }
                              />
                            </div>
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}

            {/* Explicit Confirmation Checkbox */}
            {items.length > 0 && (
              <label className="checkbox-label section-subcard" style={{ padding: '0.8rem 0.95rem' }}>
                <input
                  type="checkbox"
                  checked={userConfirmedReview}
                  onChange={(e) => {
                    setUserConfirmedReview(e.target.checked);
                    if (saveError) setSaveError('');
                  }}
                />
                <span className="text-sm">{t('import.confirmCheckboxLabel')}</span>
              </label>
            )}

            <div className="form-actions">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={onClose}
                disabled={saving}
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleAddSelectedMedicines}
                disabled={saving || selectedItems.length === 0 || !userConfirmedReview}
              >
                {saving ? <Loader2 size={16} className="spin" /> : <CheckCircle2 size={16} />}
                <span>
                  {saving
                    ? t('import.addingMedicines')
                    : t('import.addSelectedBtn', { count: selectedItems.length })}
                </span>
              </button>
            </div>
          </>
        )}

        {/* Stage 3: Import Success Summary */}
        {stage === 'success' && importResult && (
          <div className="import-success-box">
            <CheckCircle2 size={42} color="var(--success)" />
            <h3 style={{ margin: '0.35rem 0 0.25rem' }}>{t('import.successTitle')}</h3>
            <p className="text-sm text-muted" style={{ margin: '0 0 0.75rem' }}>
              {t('import.successBody', { count: importResult.addedCount })}
            </p>
            {importResult.skippedDuplicates?.length > 0 && (
              <AlertBanner type="info">
                {t('import.skippedDuplicatesNote', {
                  names: importResult.skippedDuplicates.join(', '),
                })}
              </AlertBanner>
            )}
            <div style={{ marginTop: '1rem' }}>
              <button type="button" className="btn btn-primary" onClick={onClose}>
                {t('common.close')}
              </button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
