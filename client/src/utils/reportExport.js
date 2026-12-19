function escapeCsvCell(value) {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Builds a privacy-safe RFC-4180 CSV string containing ONLY sections permitted
 * by the caller's authorization scopes.
 */
export function buildAuthorizedReportCsv({
  subjectName = 'Medi Reminder User',
  dateRangeLabel = '',
  analytics = null,
  projectedInventory = [],
  permissions = {
    canExport: true,
    canViewAdherence: true,
    canViewRefills: true,
  },
}) {
  if (!permissions.canExport) {
    throw new Error('Export permission is required to export this report.');
  }

  const lines = [];
  lines.push(['Medi Reminder Tracking Report', subjectName, dateRangeLabel].map(escapeCsvCell).join(','));
  lines.push(
    [
      'Disclaimer',
      'Informational tracking metrics only — not a medical diagnosis or treatment recommendation.',
    ]
      .map(escapeCsvCell)
      .join(',')
  );
  lines.push('');

  if (permissions.canViewAdherence && analytics?.summary) {
    const s = analytics.summary;
    lines.push('Summary Metric,Value');
    lines.push(['Total Scheduled Reminders', s.totalScheduled].map(escapeCsvCell).join(','));
    lines.push(['Eligible Scheduled Reminders', s.eligibleCount].map(escapeCsvCell).join(','));
    lines.push(['Taken', s.taken].map(escapeCsvCell).join(','));
    lines.push(['Skipped', s.skipped].map(escapeCsvCell).join(','));
    lines.push(['Missed', s.missed].map(escapeCsvCell).join(','));
    lines.push(
      ['Completion Percentage', s.completionPercent === null ? 'N/A' : `${s.completionPercent}%`]
        .map(escapeCsvCell)
        .join(',')
    );
    lines.push('');

    lines.push('Medicine Breakdown');
    lines.push(
      ['Medicine Name', 'Strength', 'Status', 'Scheduled', 'Eligible', 'Taken', 'Skipped', 'Missed', 'Completion %']
        .map(escapeCsvCell)
        .join(',')
    );
    for (const row of analytics.medicineBreakdown || []) {
      lines.push(
        [
          row.medicineName,
          row.strength,
          row.medicineStatus,
          row.totalScheduled,
          row.eligibleCount,
          row.taken,
          row.skipped,
          row.missed,
          row.completionPercent === null ? 'N/A' : `${row.completionPercent}%`,
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    }
    lines.push('');
  }

  if (permissions.canViewRefills && projectedInventory.length > 0) {
    lines.push('Refill & Inventory Summary (Estimates Only)');
    lines.push(
      ['Medicine Name', 'Available Qty', 'Unit', 'Est. Daily Use', 'Est. Days Remaining', 'Est. Run-Out Date', 'Refill Status']
        .map(escapeCsvCell)
        .join(',')
    );
    for (const inv of projectedInventory) {
      lines.push(
        [
          inv.medicineName,
          inv.availableQuantity,
          inv.unit,
          inv.estimatedDailyConsumption ?? 'Unavailable',
          inv.estimatedDaysRemaining ?? 'Unavailable',
          inv.estimatedRunOutDate || 'Unavailable',
          inv.refillStatusLabel || inv.refillStatus,
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    }
  }

  return lines.join('\r\n');
}

export function downloadCsvReport(csvContent, filename = 'medi-alarm-report.csv') {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Generates clean print-ready HTML and opens browser Save-as-PDF / Print dialog.
 */
export function buildPrintableReportHtml({
  subjectName = 'Medi Reminder User',
  dateRangeLabel = '',
  analytics = null,
  projectedInventory = [],
  permissions = {
    canExport: true,
    canViewAdherence: true,
    canViewRefills: true,
  },
}) {
  if (!permissions.canExport) {
    throw new Error('Export permission is required to export this report.');
  }

  const s = analytics?.summary;
  const medRowsHtml =
    permissions.canViewAdherence && (analytics?.medicineBreakdown || []).length > 0
      ? `
        <h2>Medicine-Wise Activity</h2>
        <table>
          <thead>
            <tr>
              <th>Medicine</th>
              <th>Status</th>
              <th>Taken</th>
              <th>Skipped</th>
              <th>Missed</th>
              <th>Completion %</th>
            </tr>
          </thead>
          <tbody>
            ${analytics.medicineBreakdown
              .map(
                (m) => `
              <tr>
                <td>${escapeHtml(m.medicineName)} ${escapeHtml(m.strength)}</td>
                <td>${escapeHtml(m.medicineStatus)}</td>
                <td>${m.taken}</td>
                <td>${m.skipped}</td>
                <td>${m.missed}</td>
                <td>${m.completionPercent === null ? '—' : `${m.completionPercent}%`}</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>`
      : '';

  const refillRowsHtml =
    permissions.canViewRefills && projectedInventory.length > 0
      ? `
        <h2>Medicine Inventory &amp; Estimated Refills</h2>
        <table>
          <thead>
            <tr>
              <th>Medicine</th>
              <th>Available</th>
              <th>Est. Remaining</th>
              <th>Est. Run-Out Date</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            ${projectedInventory
              .map(
                (inv) => `
              <tr>
                <td>${escapeHtml(inv.medicineName)}</td>
                <td>${inv.availableQuantity} ${escapeHtml(inv.unit)}</td>
                <td>${inv.estimatedDaysRemaining !== null ? `~${inv.estimatedDaysRemaining} days` : 'Unavailable'}</td>
                <td>${escapeHtml(inv.estimatedRunOutDate || 'Unavailable')}</td>
                <td>${escapeHtml(inv.refillStatusLabel || inv.refillStatus)}</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>`
      : '';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Medi Reminder Report — ${escapeHtml(subjectName)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; margin: 32px; }
    h1 { color: #0f766e; margin: 0 0 4px; font-size: 22px; }
    h2 { margin: 24px 0 8px; font-size: 16px; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; }
    .meta { color: #475569; font-size: 13px; margin-bottom: 16px; }
    .disclaimer { background: #f1f5f9; border-left: 4px solid #0f766e; padding: 10px 12px; font-size: 12px; margin-bottom: 18px; }
    .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 16px; }
    .kpi { border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px; }
    .kpi-label { font-size: 11px; color: #64748b; text-transform: uppercase; }
    .kpi-val { font-size: 20px; font-weight: 700; margin-top: 4px; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; margin-top: 8px; }
    th, td { border: 1px solid #cbd5e1; padding: 7px 9px; text-align: left; }
    th { background: #f8fafc; }
    @media print { body { margin: 16px; } }
  </style>
</head>
<body>
  <h1>Medi Reminder — Medicine &amp; Adherence Report</h1>
  <div class="meta">Profile: <strong>${escapeHtml(subjectName)}</strong> · Period: <strong>${escapeHtml(dateRangeLabel)}</strong> · Generated: ${escapeHtml(new Date().toLocaleString())}</div>
  <div class="disclaimer">
    Informational tracking report generated from recorded reminder &amp; inventory data. Estimates are not guaranteed dates, and adherence percentages are not medical diagnoses.
  </div>
  ${
    permissions.canViewAdherence && s
      ? `
      <div class="kpis">
        <div class="kpi"><div class="kpi-label">Completion %</div><div class="kpi-val">${s.completionPercent === null ? '—' : `${s.completionPercent}%`}</div></div>
        <div class="kpi"><div class="kpi-label">Taken</div><div class="kpi-val">${s.taken}</div></div>
        <div class="kpi"><div class="kpi-label">Skipped</div><div class="kpi-val">${s.skipped}</div></div>
        <div class="kpi"><div class="kpi-label">Missed</div><div class="kpi-val">${s.missed}</div></div>
      </div>`
      : ''
  }
  ${medRowsHtml}
  ${refillRowsHtml}
</body>
</html>`;
}

export function openPrintablePdfReport(options) {
  const html = buildPrintableReportHtml(options);
  const printWin = window.open('', '_blank', 'noopener,noreferrer,width=900,height=700');
  if (!printWin) {
    throw new Error('Pop-up blocked. Please allow pop-ups to print or save this report as PDF.');
  }
  printWin.document.open();
  printWin.document.write(html);
  printWin.document.close();
  printWin.focus();
  setTimeout(() => {
    printWin.print();
  }, 250);
}
