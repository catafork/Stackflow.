import { CheckCircle2, XCircle } from 'lucide-react';
import { EMPTY_PERMISSIONS, sanitizePermissions } from '../../utils/validation';

/**
 * Streamlined 7-item permission groups mapped cleanly to the underlying
 * Firestore Security Rules permission scopes (keeps UI simple without weakening security).
 */
export const SIMPLIFIED_PERMISSION_GROUPS = [
  {
    id: 'medicines_view',
    label: 'Show my Medicines',
    description: 'Let this person see your medicines, daily timings, reminder statuses, and refill levels.',
    keys: [
      'viewMedicines',
      'viewMedicineSchedules',
      'viewReminderStatuses',
      'viewPrescriptions',
      'viewRefillInfo',
    ],
  },
  {
    id: 'medicines_edit',
    label: 'Add & Edit Medicines',
    description: 'Add or update medicines, schedules, refills, and confirm doses.',
    keys: ['editMedicines', 'managePrescriptions', 'manageRefills', 'recordReminders'],
    implies: [
      'viewMedicines',
      'viewMedicineSchedules',
      'viewReminderStatuses',
      'viewPrescriptions',
      'viewRefillInfo',
    ],
  },
  {
    id: 'reports_view',
    label: 'View Reports & History',
    description: 'See adherence charts, daily/weekly/monthly history, and export reports.',
    keys: ['viewAdherenceStats', 'viewReminderHistory', 'exportReports'],
  },
  {
    id: 'medical_reports',
    label: 'Medical Reports & AI OCR',
    description: 'View and upload lab reports, scans, and AI summaries.',
    keys: ['viewMedicalReports', 'uploadMedicalReports'],
  },
  {
    id: 'care_alerts',
    label: 'Care & Missed-Dose Alerts',
    description: 'Receive notifications when doses are missed, taken, or need refill.',
    keys: ['receiveCareUpdates'],
  },
  {
    id: 'messaging',
    label: 'Private Messaging',
    description: 'Send private messages, share one-time locations, and place voice or video calls.',
    keys: ['sendMessages'],
  },
  {
    id: 'profile_emergency',
    label: 'Profile & Emergency Contact',
    description: 'See basic contact details and emergency contact numbers.',
    keys: ['viewBasicInfo', 'viewEmergencyContact'],
  },
];

function isGroupEnabled(group, safePerms) {
  return group.keys.some((k) => Boolean(safePerms[k]));
}

/**
 * Displays or edits simplified user-controlled permissions for a connection.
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

  const handleToggleGroup = (group) => {
    if (!editable || disabled || !onChange) return;
    const currentlyOn = isGroupEnabled(group, safePerms);
    const nextVal = !currentlyOn;
    const next = { ...safePerms };

    for (const k of group.keys) {
      next[k] = nextVal;
    }
    if (nextVal && Array.isArray(group.implies)) {
      for (const imp of group.implies) {
        next[imp] = true;
      }
    }
    // If turning off viewing medicines, also turn off editing medicines
    if (group.id === 'medicines_view' && !nextVal) {
      for (const k of ['editMedicines', 'managePrescriptions', 'manageRefills', 'recordReminders']) {
        next[k] = false;
      }
    }

    onChange(next);
  };

  if (!editable) {
    const items = showDenied
      ? SIMPLIFIED_PERMISSION_GROUPS
      : SIMPLIFIED_PERMISSION_GROUPS.filter((g) => isGroupEnabled(g, safePerms));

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
        {items.map((group) => {
          const allowed = isGroupEnabled(group, safePerms);
          return (
            <span
              key={group.id}
              className={`perm-pill ${allowed ? 'perm-pill-allowed' : 'perm-pill-denied'}`}
              title={`${allowed ? 'Allowed' : 'Denied'}: ${group.description}`}
            >
              {allowed ? <CheckCircle2 size={13} /> : <XCircle size={13} />}
              <span>
                {allowed ? 'Allowed' : 'Denied'} · {group.label}
              </span>
            </span>
          );
        })}
      </div>
    );
  }

  const enabledCount = SIMPLIFIED_PERMISSION_GROUPS.filter((g) =>
    isGroupEnabled(g, safePerms)
  ).length;

  return (
    <div className="form-stack" role="group" aria-label="Manage connection permissions">
      <div className="flex-between" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
        <span className="text-muted text-sm">
          Granted:{' '}
          <strong>
            {enabledCount} / {SIMPLIFIED_PERMISSION_GROUPS.length}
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
                viewEmergencyContact: true,
                viewMedicines: true,
                viewMedicineSchedules: true,
                viewReminderStatuses: true,
                viewReminderHistory: true,
                viewAdherenceStats: true,
                viewRefillInfo: true,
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

      <div className="perm-list">
        {SIMPLIFIED_PERMISSION_GROUPS.map((group) => {
          const allowed = isGroupEnabled(group, safePerms);
          return (
            <label
              key={group.id}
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
                  onChange={() => handleToggleGroup(group)}
                  aria-label={group.label}
                />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>{group.label}</div>
                  {!compact && (
                    <div className="text-muted text-sm" style={{ marginTop: '0.12rem' }}>
                      {group.description}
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
  );
}
