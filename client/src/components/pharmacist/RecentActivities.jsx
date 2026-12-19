import { Activity } from 'lucide-react';
import { Link } from 'react-router-dom';
import { StatusBadge } from '../common/StatusBadge';
import { AUDIT_ACTION_LABELS } from '../../utils/medicineValidation';
import { formatDateValue, toMillis } from '../../utils/patientValidation';

export function RecentActivities({
  auditLogs = [],
  patients = [],
  patientMap = {},
  maxItems = 6,
}) {
  const auditItems = auditLogs.map((log) => {
    const patient = patientMap[log.patientId];
    const badgeVariant = log.actionType?.includes('discontinued')
      ? 'discontinued'
      : log.actionType?.includes('completed')
        ? 'completed'
        : log.actionType?.includes('paused')
          ? 'paused'
          : 'active';

    return {
      key: log.id || log.logId,
      title: log.summary || AUDIT_ACTION_LABELS[log.actionType] || log.actionType,
      subtitle: `${AUDIT_ACTION_LABELS[log.actionType] || log.actionType} · ${
        patient?.fullName || log.patientId
      }`,
      badge: badgeVariant,
      timestamp: log.timestamp,
      link: log.medicineId ? `/pharmacist/medicines/${log.medicineId}` : null,
    };
  });

  const patientItems = patients.slice(0, 4).map((p) => ({
    key: `patient_${p.docId || p.patientId}`,
    title: `Patient registered: ${p.fullName}`,
    subtitle: `New Patient · ${p.patientId}`,
    badge: p.status || 'active',
    timestamp: p.createdAt,
    link: `/pharmacist/patients/${p.docId || p.patientId}`,
  }));

  const combined = [...auditItems, ...patientItems]
    .sort((a, b) => toMillis(b.timestamp) - toMillis(a.timestamp))
    .slice(0, maxItems);

  return (
    <section className="card">
      <div className="card-top">
        <div className="card-top-title">
          <Activity size={19} color="var(--primary)" />
          <h2>Recent Activities</h2>
        </div>
        <Link to="/pharmacist/medicines/history" className="btn btn-ghost btn-xs">
          Full Audit History
        </Link>
      </div>

      <div className="card-body">

      {combined.length === 0 ? (
        <div className="section-subcard text-muted text-sm">
          Recent patient additions, prescription updates, schedule changes, and medicine status
          events will appear here automatically.
        </div>
      ) : (
        <ul className="activity-list">
          {combined.map((item) => (
            <li key={item.key} className="activity-item">
              <div>
                <div style={{ fontWeight: 600 }}>
                  {item.link ? <Link to={item.link}>{item.title}</Link> : item.title}
                </div>
                <div className="text-muted text-sm">
                  {item.subtitle} · {formatDateValue(item.timestamp, true)}
                </div>
              </div>
              <StatusBadge status={item.badge} />
            </li>
          ))}
        </ul>
      )}
      </div>
    </section>
  );
}
