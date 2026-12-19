import { CalendarClock, FileText, Pill, UserCheck, Users } from 'lucide-react';

export function DashboardStats({ metrics }) {
  const cards = [
    {
      label: 'Total Assigned Patients',
      value: metrics?.totalAssignedPatients ?? 0,
      icon: Users,
      bg: 'var(--primary-soft)',
      color: 'var(--primary)',
    },
    {
      label: 'Active Patients',
      value: metrics?.activePatients ?? 0,
      icon: UserCheck,
      bg: 'var(--success-bg)',
      color: 'var(--success)',
    },
    {
      label: 'Total Active Medicines',
      value: metrics?.totalActiveMedicines ?? 0,
      icon: Pill,
      bg: 'var(--secondary-soft)',
      color: 'var(--secondary)',
    },
    {
      label: 'Scheduled Medicines',
      value: metrics?.scheduledMedicines ?? 0,
      icon: CalendarClock,
      bg: 'var(--warning-bg)',
      color: 'var(--warning)',
    },
    {
      label: 'Recently Updated Rx (30d)',
      value: metrics?.recentlyUpdatedPrescriptions ?? 0,
      icon: FileText,
      bg: 'var(--surface-muted)',
      color: 'var(--text)',
    },
  ];

  return (
    <div className="stats-grid-5" role="region" aria-label="Pharmacist Dashboard Summary">
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <div key={card.label} className="stat-card">
            <div>
              <div className="stat-value">{card.value}</div>
              <div className="stat-label">{card.label}</div>
            </div>
            <span
              className="stat-icon"
              style={{ background: card.bg, color: card.color }}
              aria-hidden="true"
            >
              <Icon size={21} />
            </span>
          </div>
        );
      })}
    </div>
  );
}
