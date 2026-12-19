import { Calendar } from 'lucide-react';
import { DATE_RANGE_PRESETS } from '../../utils/analyticsEngine';

export function DateRangeFilter({
  preset = 'this_week',
  customStart = '',
  customEnd = '',
  resolvedRange = null,
  onPresetChange,
  onCustomChange,
}) {
  return (
    <div className="date-filter-bar" role="region" aria-label="Report date filter">
      <div className="flex-row" style={{ flexWrap: 'wrap', gap: '0.4rem' }}>
        <span className="flex-row text-muted text-sm" style={{ gap: '0.3rem', fontWeight: 600 }}>
          <Calendar size={15} />
          <span>Period:</span>
        </span>
        {DATE_RANGE_PRESETS.map((opt) => (
          <button
            key={opt.value}
            type="button"
            className={`tag-pill-btn ${preset === opt.value ? 'active' : ''}`}
            style={{ fontSize: '0.8rem', padding: '0.3rem 0.68rem' }}
            onClick={() => onPresetChange(opt.value)}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {preset === 'custom' ? (
        <div className="flex-row mt-1" style={{ flexWrap: 'wrap', gap: '0.6rem' }}>
          <label className="flex-row text-sm" style={{ gap: '0.35rem' }}>
            <span className="text-muted">From:</span>
            <input
              type="date"
              className="input"
              style={{ width: 'auto' }}
              value={customStart}
              onChange={(e) => onCustomChange({ start: e.target.value, end: customEnd })}
            />
          </label>
          <label className="flex-row text-sm" style={{ gap: '0.35rem' }}>
            <span className="text-muted">To:</span>
            <input
              type="date"
              className="input"
              style={{ width: 'auto' }}
              value={customEnd}
              onChange={(e) => onCustomChange({ start: customStart, end: e.target.value })}
            />
          </label>
        </div>
      ) : (
        resolvedRange && (
          <div className="text-muted text-sm mt-1">
            Showing <strong>{resolvedRange.startDate}</strong> to{' '}
            <strong>{resolvedRange.endDate}</strong>
          </div>
        )
      )}
    </div>
  );
}
