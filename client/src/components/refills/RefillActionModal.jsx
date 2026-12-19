import { useState } from 'react';
import { AlertBanner } from '../common/AlertBanner';
import { ADJUSTMENT_TYPES } from '../../utils/refillEngine';

export function RefillActionForm({
  mode = 'refill', // 'refill' | 'adjust'
  item,
  todayIso = '',
  busy = false,
  onSubmitRefill,
  onSubmitAdjust,
  onCancel,
}) {
  const [quantity, setQuantity] = useState(mode === 'refill' ? '30' : '');
  const [refillDate, setRefillDate] = useState(todayIso || new Date().toISOString().slice(0, 10));
  const [adjustmentType, setAdjustmentType] = useState('purchased');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');

  const currentQty = Number(item?.availableQuantity ?? 0);
  const unit = item?.unit || 'tablets';
  const num = Number(quantity);

  const previewNextQty = (() => {
    if (quantity === '' || !Number.isFinite(num) || num < 0) return currentQty;
    if (mode === 'refill' || adjustmentType === 'purchased') {
      return Math.round((currentQty + num) * 100) / 100;
    }
    if (adjustmentType === 'consumed' || adjustmentType === 'damaged_or_lost') {
      return Math.max(0, Math.round((currentQty - num) * 100) / 100);
    }
    return Math.max(0, Math.round(num * 100) / 100);
  })();

  const handleSubmit = (e) => {
    e.preventDefault();
    setError('');
    if (quantity === '' || !Number.isFinite(num) || num < 0) {
      setError('Enter a valid non-negative number.');
      return;
    }
    if ((mode === 'refill' || adjustmentType !== 'correction') && num <= 0) {
      setError('Enter a quantity greater than 0.');
      return;
    }
    if (mode === 'refill') {
      onSubmitRefill({ quantityAdded: num, refillDate, notes });
    } else {
      onSubmitAdjust({ adjustmentType, amount: num, notes });
    }
  };

  return (
    <form className="form-stack" onSubmit={handleSubmit} noValidate>
      {error && <AlertBanner type="danger">{error}</AlertBanner>}

      <div className="section-subcard">
        <div className="flex-between">
          <div>
            <strong>{item?.medicineName}</strong>
            <div className="text-muted text-sm">
              Current stock: <strong>{currentQty} {unit}</strong>
            </div>
          </div>
          <div className="text-sm">
            After update: <strong>{previewNextQty} {unit}</strong>
          </div>
        </div>
      </div>

      {mode === 'adjust' && (
        <div>
          <label className="label" htmlFor="adj-type">
            Adjustment Reason *
          </label>
          <select
            id="adj-type"
            className="input"
            value={adjustmentType}
            onChange={(e) => setAdjustmentType(e.target.value)}
          >
            {ADJUSTMENT_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="form-grid-2">
        <div>
          <label className="label" htmlFor="refill-qty-input">
            {mode === 'refill'
              ? `Newly Purchased Quantity (${unit}) *`
              : adjustmentType === 'correction'
                ? `New Exact Available Quantity (${unit}) *`
                : `Quantity (${unit}) *`}
          </label>
          <input
            id="refill-qty-input"
            type="number"
            min={mode === 'adjust' && adjustmentType === 'correction' ? '0' : '0.25'}
            step="0.5"
            className="input"
            placeholder={mode === 'refill' ? 'e.g., 30' : 'Enter quantity'}
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            required
          />
        </div>

        {mode === 'refill' && (
          <div>
            <label className="label" htmlFor="refill-date-input">
              Refill Date *
            </label>
            <input
              id="refill-date-input"
              type="date"
              className="input"
              value={refillDate}
              onChange={(e) => setRefillDate(e.target.value)}
              required
            />
          </div>
        )}
      </div>

      <div>
        <label className="label" htmlFor="refill-notes-input">
          Notes (Optional)
        </label>
        <input
          id="refill-notes-input"
          type="text"
          maxLength={240}
          className="input"
          placeholder={
            mode === 'refill'
              ? 'e.g., Pharmacy refill receipt #104'
              : 'e.g., Dropped 2 tablets / manual bottle count'
          }
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </div>

      <div className="form-actions">
        <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy
            ? 'Saving...'
            : mode === 'refill'
              ? 'Confirm Refill'
              : 'Confirm Quantity Adjustment'}
        </button>
      </div>
    </form>
  );
}
