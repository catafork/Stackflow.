import { REFILL_STATUS_META } from '../../utils/refillEngine';

/**
 * Taken vs. Skipped vs. Missed SVG Doughnut Chart with center adherence percentage.
 */
export function TakenSkippedMissedDoughnut({
  taken = 0,
  skipped = 0,
  missed = 0,
  completionPercent = null,
}) {
  const total = taken + skipped + missed;
  if (total === 0) {
    return (
      <div className="chart-empty">
        No resolved doses (Taken, Skipped, or Missed) recorded in this period yet.
      </div>
    );
  }

  const radius = 58;
  const circumference = 2 * Math.PI * radius;
  const segments = [
    { key: 'taken', label: 'Taken', value: taken, color: '#15803d' },
    { key: 'skipped', label: 'Skipped', value: skipped, color: '#d97706' },
    { key: 'missed', label: 'Missed', value: missed, color: '#dc2626' },
  ].filter((s) => s.value > 0);

  let cumulativeFraction = 0;

  return (
    <div className="doughnut-layout">
      <svg
        viewBox="0 0 160 160"
        className="doughnut-svg"
        role="img"
        aria-label={`Taken ${taken}, Skipped ${skipped}, Missed ${missed}`}
      >
        <circle cx="80" cy="80" r={radius} fill="none" stroke="#e2e8f0" strokeWidth="20" />
        {segments.map((seg) => {
          const frac = seg.value / total;
          const dash = frac * circumference;
          const offset = -cumulativeFraction * circumference;
          cumulativeFraction += frac;
          return (
            <circle
              key={seg.key}
              cx="80"
              cy="80"
              r={radius}
              fill="none"
              stroke={seg.color}
              strokeWidth="20"
              strokeDasharray={`${dash} ${circumference - dash}`}
              strokeDashoffset={offset}
              transform="rotate(-90 80 80)"
            >
              <title>
                {seg.label}: {seg.value} ({Math.round(frac * 100)}%)
              </title>
            </circle>
          );
        })}
        <text x="80" y="76" textAnchor="middle" className="doughnut-center-val">
          {completionPercent === null ? '—' : `${completionPercent}%`}
        </text>
        <text x="80" y="94" textAnchor="middle" className="doughnut-center-sub">
          Adherence
        </text>
      </svg>

      <div className="chart-legend-stack">
        {[
          { label: 'Taken', value: taken, color: '#15803d' },
          { label: 'Skipped', value: skipped, color: '#d97706' },
          { label: 'Missed', value: missed, color: '#dc2626' },
        ].map((row) => (
          <div key={row.label} className="chart-legend-row">
            <span className="flex-row" style={{ gap: '0.45rem' }}>
              <span className="legend-dot" style={{ background: row.color }} />
              <span>{row.label}</span>
            </span>
            <strong>
              {row.value} ({Math.round((row.value / total) * 100)}%)
            </strong>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Stacked Daily Medicine Activity Bar Chart (Taken / Skipped / Missed per day).
 */
export function DailyActivityBarChart({ dailySeries = [], onSelectDate = null }) {
  const hasAny = dailySeries.some((d) => d.taken + d.skipped + d.missed > 0);
  if (dailySeries.length === 0 || !hasAny) {
    return (
      <div className="chart-empty">
        Not enough daily activity data in this timeframe to display a bar chart.
      </div>
    );
  }

  const maxDayTotal = Math.max(
    1,
    ...dailySeries.map((d) => d.taken + d.skipped + d.missed)
  );
  const visible = dailySeries.slice(-14);

  return (
    <div>
      <div className="stacked-bar-chart" role="img" aria-label="Daily Taken, Skipped, and Missed chart">
        {visible.map((day) => {
          const total = day.taken + day.skipped + day.missed;
          const takenPct = (day.taken / maxDayTotal) * 100;
          const skippedPct = (day.skipped / maxDayTotal) * 100;
          const missedPct = (day.missed / maxDayTotal) * 100;
          return (
            <button
              key={day.localDate}
              type="button"
              className="stacked-bar-col"
              onClick={() => onSelectDate?.(day.localDate)}
              title={`${day.localDate}: Taken ${day.taken}, Skipped ${day.skipped}, Missed ${day.missed}`}
            >
              <div className="stacked-bar-track">
                {day.missed > 0 && (
                  <div
                    className="bar-seg seg-missed"
                    style={{ height: `${missedPct}%` }}
                  />
                )}
                {day.skipped > 0 && (
                  <div
                    className="bar-seg seg-skipped"
                    style={{ height: `${skippedPct}%` }}
                  />
                )}
                {day.taken > 0 && (
                  <div
                    className="bar-seg seg-taken"
                    style={{ height: `${takenPct}%` }}
                  />
                )}
              </div>
              <span className="stacked-bar-count">{total}</span>
              <span className="stacked-bar-label">{day.weekday || day.label}</span>
              <span className="text-muted" style={{ fontSize: '0.68rem' }}>
                {day.localDate.slice(5)}
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex-row mt-1" style={{ justifyContent: 'center', gap: '1rem', fontSize: '0.8rem' }}>
        <span className="flex-row" style={{ gap: '0.3rem' }}>
          <span className="legend-dot" style={{ background: '#15803d' }} /> Taken
        </span>
        <span className="flex-row" style={{ gap: '0.3rem' }}>
          <span className="legend-dot" style={{ background: '#d97706' }} /> Skipped
        </span>
        <span className="flex-row" style={{ gap: '0.3rem' }}>
          <span className="legend-dot" style={{ background: '#dc2626' }} /> Missed
        </span>
      </div>
    </div>
  );
}

/**
 * Adherence Percentage Trend SVG Line Chart (plots only days with eligible reminders).
 */
export function AdherenceTrendLineChart({ dailySeries = [] }) {
  const pointsData = dailySeries.filter((d) => d.completionPercent !== null);
  if (pointsData.length < 2) {
    return (
      <div className="chart-empty">
        At least 2 days with eligible reminder activity are required to display a trend line.
      </div>
    );
  }

  const width = 560;
  const height = 190;
  const padX = 36;
  const padY = 22;
  const chartW = width - padX * 2;
  const chartH = height - padY * 2;

  const coords = pointsData.map((d, idx) => {
    const x =
      padX + (pointsData.length === 1 ? chartW / 2 : (idx / (pointsData.length - 1)) * chartW);
    const y = padY + chartH - (d.completionPercent / 100) * chartH;
    return { ...d, x, y };
  });

  const linePoints = coords.map((c) => `${c.x},${c.y}`).join(' ');
  const areaPath = `M ${coords[0].x},${padY + chartH} L ${coords
    .map((c) => `${c.x},${c.y}`)
    .join(' L ')} L ${coords[coords.length - 1].x},${padY + chartH} Z`;

  return (
    <div className="trend-svg-wrap">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="trend-svg"
        role="img"
        aria-label="Adherence percentage trend over time"
      >
        {[0, 50, 100].map((val) => {
          const y = padY + chartH - (val / 100) * chartH;
          return (
            <g key={val}>
              <line x1={padX} y1={y} x2={width - padX} y2={y} stroke="#e2e8f0" strokeDasharray="3 3" />
              <text x={padX - 6} y={y + 4} textAnchor="end" fontSize="10" fill="#64748b">
                {val}%
              </text>
            </g>
          );
        })}

        <path d={areaPath} fill="rgba(15, 118, 110, 0.12)" />
        <polyline fill="none" stroke="#0f766e" strokeWidth="2.6" points={linePoints} />

        {coords.map((c) => (
          <g key={c.localDate}>
            <circle cx={c.x} cy={c.y} r="4.5" fill="#0f766e" stroke="#ffffff" strokeWidth="1.5">
              <title>
                {c.localDate}: {c.completionPercent}% ({c.taken}/{c.eligibleCount} taken)
              </title>
            </circle>
          </g>
        ))}

        <text x={padX} y={height - 4} fontSize="10" fill="#64748b">
          {coords[0].localDate}
        </text>
        <text x={width - padX} y={height - 4} textAnchor="end" fontSize="10" fill="#64748b">
          {coords[coords.length - 1].localDate}
        </text>
      </svg>
    </div>
  );
}

/**
 * Medicine-Wise Activity Horizontal Comparison Bars.
 */
export function MedicineComparisonChart({ medicineBreakdown = [] }) {
  if (medicineBreakdown.length === 0) {
    return (
      <div className="chart-empty">
        No medicine-wise reminder records found in this selected period.
      </div>
    );
  }

  return (
    <div className="form-stack" style={{ gap: '0.65rem' }}>
      {medicineBreakdown.map((med) => {
        const pct = med.completionPercent ?? 0;
        const barColor =
          med.completionPercent === null
            ? '#94a3b8'
            : pct >= 80
              ? '#15803d'
              : pct >= 40
                ? '#d97706'
                : '#dc2626';
        return (
          <div key={med.medicineId} className="med-compare-row">
            <div className="flex-between" style={{ marginBottom: '0.25rem' }}>
              <div>
                <strong>{med.medicineName}</strong>{' '}
                {med.strength && <span className="text-muted text-sm">({med.strength})</span>}
                {med.medicineStatus !== 'active' && (
                  <span className="badge badge-neutral" style={{ marginLeft: '0.4rem', fontSize: '0.7rem' }}>
                    {med.medicineStatus}
                  </span>
                )}
              </div>
              <span className="text-sm">
                <strong>{med.completionPercent === null ? '—' : `${med.completionPercent}%`}</strong>{' '}
                <span className="text-muted">
                  ({med.taken}T · {med.skipped}S · {med.missed}M)
                </span>
              </span>
            </div>
            <div className="progress-track">
              <div
                className="progress-fill"
                style={{ width: `${pct}%`, background: barColor }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Refill Status Distribution Visual Bar.
 */
export function RefillStatusChart({ refillCounts }) {
  const total = Number(refillCounts?.totalTracked || 0);
  if (total === 0) {
    return (
      <div className="chart-empty">
        No medicines have inventory tracking enabled yet.
      </div>
    );
  }

  const rows = [
    { key: 'sufficient', count: refillCounts.sufficient },
    { key: 'refill_soon', count: refillCounts.refillSoon },
    { key: 'refill_required', count: refillCounts.refillRequired },
    { key: 'out_of_stock', count: refillCounts.outOfStock },
    { key: 'estimate_unavailable', count: refillCounts.estimateUnavailable },
  ];

  return (
    <div className="form-stack" style={{ gap: '0.55rem' }}>
      <div className="refill-dist-bar" role="img" aria-label="Refill status distribution">
        {rows.map((r) =>
          r.count > 0 ? (
            <div
              key={r.key}
              style={{
                width: `${(r.count / total) * 100}%`,
                background: REFILL_STATUS_META[r.key].color,
              }}
              title={`${REFILL_STATUS_META[r.key].label}: ${r.count}`}
            />
          ) : null
        )}
      </div>
      <div className="chart-legend-stack">
        {rows.map((r) => (
          <div key={r.key} className="chart-legend-row">
            <span className="flex-row" style={{ gap: '0.45rem' }}>
              <span
                className="legend-dot"
                style={{ background: REFILL_STATUS_META[r.key].color }}
              />
              <span>{REFILL_STATUS_META[r.key].label}</span>
            </span>
            <strong>{r.count}</strong>
          </div>
        ))}
      </div>
    </div>
  );
}
