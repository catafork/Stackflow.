import { CheckCircle2, XCircle } from 'lucide-react';
import {
  EMPTY_PERMISSIONS,
  PERMISSION_DEFINITIONS,
  sanitizePermissions,
} from '../../utils/validation';

/**
 * Displays or edits the granular user-controlled permissions for a connection.
 * - editable=true: renders categorized accessible toggle cards with least-privilege presets.
 * - editable=false: renders clean Allowed / Denied summary pills.
 */
export function PermissionMatrix({
  permissions,
  editable = false,
  disabled = false,
  onChange = null,
  showDenied = true,
  compact = false,
}) {
  const safePerms = sanitizePermissions(permissions);

  const handleToggle = (key) => {
    if (!editable || disabled || !onChange) return;
    const next = { ...safePerms, [key]: !safePerms[key] };

    // Logical view prerequisites when granting write capabilities
    if (key === 'editMedicines' && next.editMedicines) {
      next.viewMedicines = true;
      next.viewMedicineSchedules = true;
    }
    if (key === 'managePrescriptions' && next.managePrescriptions) {
      next.viewPrescriptions = true;
      next.editMedicines = true;
      next.viewMedicines = true;
      next.viewMedicineSchedules = true;
    }
    if (key === 'editProfile' && next.editProfile) {
      next.viewBasicInfo = true;
    }
    if (key === 'recordReminders' && next.recordReminders) {
      next.viewReminderStatuses = true;
      next.viewMedicines = true;
    }
    if (key === 'manageRefills' && next.manageRefills) {
      next.viewRefillInfo = true;
      next.viewMedicines = true;
    }
    if (key === 'exportReports' && next.exportReports) {
      next.viewAdherenceStats = true;
    }
    onChange(next);
  };

  if (!editable) {
    const items = showDenied
      ? PERMISSION_DEFINITIONS
      : PERMISSION_DEFINITIONS.filter((def) => safePerms[def.key]);

    if (items.length === 0) {
      return (
        <div className="perm-pill-grid">
          <span className="perm-pill perm-pill-denied">
            <XCircle size={13} />
            <span>No permissions granted</span>
          </span>
        </div>
      );
    }

    return (
      <div className="perm-pill-grid" aria-label="Connection permissions">
        {items.map((def) => {
          const allowed = Boolean(safePerms[def.key]);
          return (
            <span
              key={def.key}
              className={`perm-pill ${allowed ? 'perm-pill-allowed' : 'perm-pill-denied'}`}
              title={`${allowed ? 'Allowed' : 'Denied'}: ${def.description}`}
            >
              {allowed ? <CheckCircle2 size={13} /> : <XCircle size={13} />}
              <span>
                {allowed ? 'Allowed' : 'Denied'} · {def.label}
              </span>
            </span>
          );
        })}
      </div>
    );
  }

  // Group definitions by category for scannable least-privilege selection
  const categories = [];
  const byCategory = {};
  for (const def of PERMISSION_DEFINITIONS) {
    if (!byCategory[def.category]) {
      byCategory[def.category] = [];
      categories.push(def.category);
    }
    byCategory[def.category].push(def);
  }

  return (
    <div className="form-stack" role="group" aria-label="Manage connection permissions">
      <div className="flex-between" style={{ gap: '0.5rem' }}>
        <span className="text-muted text-sm">
          Granted:{' '}
          <strong>
            {Object.values(safePerms).filter(Boolean).length} / {PERMISSION_DEFINITIONS.length}
          </strong>{' '}
          permissions
        </span>
        <div className="flex-row" style={{ gap: '0.4rem' }}>
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            disabled={disabled}
            onClick={() =>
              onChange?.({
                ...EMPTY_PERMISSIONS,
                viewBasicInfo: true,
                viewMedicines: true,
                viewMedicineSchedules: true,
                viewReminderStatuses: true,
                viewReminderHistory: true,
                viewAdherenceStats: true,
                receiveCareUpdates: true,
              })
            }
          >
            Family Monitor Preset (Read-Only)
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            disabled={disabled}
            onClick={() => onChange?.({ ...EMPTY_PERMISSIONS })}
          >
            Clear All
          </button>
        </div>
      </div>

      {categories.map((cat) => (
        <div key={cat} className="form-stack" style={{ gap: '0.45rem' }}>
          <div className="form-label" style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
            {cat}
          </div>
          <div className="perm-list">
            {byCategory[cat].map((def) => {
              const allowed = Boolean(safePerms[def.key]);
              return (
                <label
                  key={def.key}
                  className={`perm-toggle-row ${allowed ? 'allowed' : ''}`}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '0.65rem',
                      minWidth: 0,
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={allowed}
                      disabled={disabled}
                      onChange={() => handleToggle(def.key)}
                      aria-label={def.label}
                    />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>{def.label}</div>
                      {!compact && (
                        <div className="text-muted text-sm" style={{ marginTop: '0.12rem' }}>
                          {def.description}
                        </div>
                      )}
                    </div>
                  </div>
                  <span
                    className={`badge ${allowed ? 'badge-success' : 'badge-neutral'}`}
                    style={{ flexShrink: 0 }}
                  >
                    {allowed ? 'Allowed' : 'Denied'}
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
