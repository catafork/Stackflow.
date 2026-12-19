export function StatusBadge({ status }) {
  const normalized = String(status || 'unknown').toLowerCase();
  const variantMap = {
    active: 'success',
    approved: 'success',
    verified: 'success',
    taken: 'success',
    completed: 'info',
    upcoming: 'info',
    paused: 'warning',
    snoozed: 'warning',
    due: 'warning',
    inactive: 'neutral',
    ended: 'neutral',
    skipped: 'neutral',
    cancelled: 'neutral',
    used: 'neutral',
    expired: 'neutral',
    pending: 'warning',
    rejected: 'danger',
    declined: 'danger',
    discontinued: 'danger',
    missed: 'danger',
    revoked: 'danger',
    suspended: 'danger',
    unverified: 'warning',
  };

  const labelMap = {
    family_member: 'Family Member',
    patient: 'Patient',
    pharmacist: 'Pharmacist',
    admin: 'Administrator',
    due: 'Due Now',
    upcoming: 'Upcoming',
    snoozed: 'Snoozed',
    taken: 'Taken',
    skipped: 'Skipped',
    missed: 'Missed',
  };

  const variant = variantMap[normalized] || 'neutral';
  const label = labelMap[normalized] || normalized.replace(/_/g, ' ');

  return <span className={`badge badge-${variant}`}>{label}</span>;
}
