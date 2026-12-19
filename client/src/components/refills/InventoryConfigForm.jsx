import { useMemo, useState } from 'react';
import { AlertBanner } from '../common/AlertBanner';
import {
  computeInventoryProjection,
  INVENTORY_UNITS,
  REFILL_STATUS_META,
  THRESHOLD_TYPES,
  validateInventoryForm,
} from '../../utils/refillEngine';

export function InventoryConfigForm({
  medicine,
  schedules = [],
  existingInventory = null,
  todayIso = null,
  busy = false,
  onSubmit,
  onCancel,
}) {
  const [values, setValues] = useState({
    availableQuantity:
      existingInventory?.availableQuantity !== undefined
        ? String(existingInventory.availableQuantity)
        : '30',
    unit: existingInventory?.unit || 'tablets',
    quantityPerDose:
      existingInventory?.quantityPerDose !== undefined
        ? String(existingInventory.quantityPerDose)
        : '1',
    thresholdType: existingInventory?.thresholdType || 'days',
    thresholdDays:
      existingInventory?.thresholdDays !== undefined
        ? String(existingInventory.thresholdDays)
        : '5',
    thresholdQuantity:
      existingInventory?.thresholdQuantity !== undefined
        ? String(existingInventory.thresholdQuantity)
        : '10',
    manualDailyConsumption:
      existingInventory?.manualDailyConsumption !== null &&
      existingInventory?.manualDailyConsumption !== undefined
        ? String(existingInventory.manualDailyConsumption)
        : '',
    autoDeductOnTaken: Boolean(existingInventory?.autoDeductOnTaken),
    lastRefillDate: existingInventory?.lastRefillDate || '',
    notes: '',
  });
  const [errors, setErrors] = useState({});

  const livePreview = useMemo(
    () =>
      computeInventoryProjection({
        inventory: {
          availableQuantity: Number(values.availableQuantity) || 0,
          unit: values.unit,
          quantityPerDose: Number(values.quantityPerDose) || 1,
          thresholdType: values.thresholdType,
          thresholdDays: Number(values.thresholdDays) || 0,
          thresholdQuantity: Number(values.thresholdQuantity) || 0,
          manualDailyConsumption:
            values.manualDailyConsumption !== '' ? Number(values.manualDailyConsumption) : null,
        },
        medicine,
        schedules,
        todayIso,
      }),
    [values, medicine, schedules, todayIso]
  );

  const handleChange = (field, val) => {
    setValues((prev) => ({ ...prev, [field]: val }));
    setErrors((prev) => ({ ...prev, [field]: '' }));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const errs = validateInventoryForm(values);
    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      return;
    }
    onSubmit(values);
  };

  const statusMeta = REFILL_STATUS_META[livePreview.refillStatus] || REFILL_STATUS_META.sufficient;

  return (
    <form className="form-stack" onSubmit={handleSubmit} noValidate>
      <div className="section-subcard">
        <div className="flex-between">
          <div>
            <strong>{medicine?.medicineName}</strong>{' '}
            {medicine?.strength && <span className="text-muted">({medicine.strength})</span>}
            <div className="text-muted text-sm">
              {medicine?.dosageInstructions || 'Prescribed medicine'} · {medicine?.frequency || 'No frequency'}
            </div>
          </div>
          <span className={`badge ${statusMeta.badgeClass}`}>{statusMeta.label}</span>
        </div>
      </div>

      <div className="form-grid-2">
        <div>
          <label className="label" htmlFor="inv-qty">
            Available Quantity *
          </label>
          <input
            id="inv-qty"
            type="number"
            min="0"
            step="0.5"
            className="input"
            value={values.availableQuantity}
            onChange={(e) => handleChange('availableQuantity', e.target.value)}
            required
          />
          {errors.availableQuantity && <div className="field-error">{errors.availableQuantity}</div>}
        </div>

        <div>
          <label className="label" htmlFor="inv-unit">
            Quantity Unit *
          </label>
          <select
            id="inv-unit"
            className="input"
            value={values.unit}
            onChange={(e) => handleChange('unit', e.target.value)}
          >
            {INVENTORY_UNITS.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
          {errors.unit && <div className="field-error">{errors.unit}</div>}
        </div>

        <div>
          <label className="label" htmlFor="inv-per-dose">
            Quantity Per Dose *
          </label>
          <input
            id="inv-per-dose"
            type="number"
            min="0.25"
            max="100"
            step="0.25"
            className="input"
            value={values.quantityPerDose}
            onChange={(e) => handleChange('quantityPerDose', e.target.value)}
            required
          />
          {errors.quantityPerDose && <div className="field-error">{errors.quantityPerDose}</div>}
        </div>

        <div>
          <label className="label" htmlFor="inv-manual-daily">
            Manual Daily Estimate (Optional)
          </label>
          <input
            id="inv-manual-daily"
            type="number"
            min="0.1"
            step="0.1"
            className="input"
            placeholder="Auto-calculated from schedule"
            value={values.manualDailyConsumption}
            onChange={(e) => handleChange('manualDailyConsumption', e.target.value)}
          />
          {errors.manualDailyConsumption && (
            <div className="field-error">{errors.manualDailyConsumption}</div>
          )}
        </div>
      </div>

      <div>
        <label className="label" htmlFor="inv-threshold-type">
          Refill Threshold Rule
        </label>
        <select
          id="inv-threshold-type"
          className="input"
          value={values.thresholdType}
          onChange={(e) => handleChange('thresholdType', e.target.value)}
        >
          {THRESHOLD_TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
      </div>

      <div className="form-grid-2">
        {(values.thresholdType === 'days' || values.thresholdType === 'both') && (
          <div>
            <label className="label" htmlFor="inv-threshold-days">
              Alert When ≤ Days Remaining
            </label>
            <input
              id="inv-threshold-days"
              type="number"
              min="1"
              max="90"
              className="input"
              value={values.thresholdDays}
              onChange={(e) => handleChange('thresholdDays', e.target.value)}
            />
            {errors.thresholdDays && <div className="field-error">{errors.thresholdDays}</div>}
          </div>
        )}

        {(values.thresholdType === 'quantity' || values.thresholdType === 'both') && (
          <div>
            <label className="label" htmlFor="inv-threshold-qty">
              Alert When ≤ Remaining ({values.unit})
            </label>
            <input
              id="inv-threshold-qty"
              type="number"
              min="1"
              step="1"
              className="input"
              value={values.thresholdQuantity}
              onChange={(e) => handleChange('thresholdQuantity', e.target.value)}
            />
            {errors.thresholdQuantity && (
              <div className="field-error">{errors.thresholdQuantity}</div>
            )}
          </div>
        )}
      </div>

      <label className="perm-toggle-row" style={{ cursor: 'pointer' }}>
        <div style={{ display: 'flex', gap: '0.65rem', alignItems: 'flex-start' }}>
          <input
            type="checkbox"
            checked={values.autoDeductOnTaken}
            onChange={(e) => handleChange('autoDeductOnTaken', e.target.checked)}
          />
          <div>
            <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>
              Auto-deduct on confirmed &quot;Taken&quot; doses
            </div>
            <div className="text-muted text-sm">
              When enabled, deducts {values.quantityPerDose || 1} {values.unit} only when a dose is
              explicitly marked Taken (never merely because a reminder was scheduled).
            </div>
          </div>
        </div>
      </label>

      <AlertBanner type="info">
        <div className="text-sm">
          <strong>Live Supply Estimate (Not Guaranteed):</strong>{' '}
          {livePreview.estimatedDailyConsumption !== null ? (
            <>
              ~{livePreview.estimatedDailyConsumption} {livePreview.unit}/day ({livePreview.consumptionBasisLabel}) ·{' '}
              <strong>~{livePreview.estimatedDaysRemaining} days</strong> remaining · Est. run-out:{' '}
              <strong>{livePreview.estimatedRunOutDate}</strong>
            </>
          ) : (
            <span>{livePreview.consumptionBasisLabel}</span>
          )}
        </div>
      </AlertBanner>

      <div className="form-actions">
        <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? 'Saving...' : existingInventory ? 'Save Inventory Settings' : 'Start Tracking Inventory'}
        </button>
      </div>
    </form>
  );
}
