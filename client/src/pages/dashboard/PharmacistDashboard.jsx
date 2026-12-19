import { useEffect, useMemo, useState } from 'react';
import {
  BadgeCheck,
  CalendarClock,
  Clock,
  Pill,
  Plus,
  Users,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { StatusBadge } from '../../components/common/StatusBadge';
import { DashboardStats } from '../../components/pharmacist/DashboardStats';
import { RecentActivities } from '../../components/pharmacist/RecentActivities';
import { RecentPatients } from '../../components/pharmacist/RecentPatients';
import { useAuth } from '../../hooks/useAuth';
import { useMedicines } from '../../hooks/useMedicines';
import { useMedicineSchedules } from '../../hooks/useMedicineSchedules';
import { usePatients } from '../../hooks/usePatients';
import { fetchAuditLogsForPharmacist } from '../../services/medicineAuditService';
import {
  buildUpcomingScheduleList,
  computeDashboardMetrics,
  formatTime12Hour,
} from '../../utils/medicineValidation';
import { formatDateValue } from '../../utils/patientValidation';
import { PatientManagement } from '../pharmacist/PatientManagement';

export function PharmacistDashboard() {
  const { firebaseUser, userProfile } = useAuth();
  const isAdmin = userProfile?.role === 'admin';

  const { patients } = usePatients();
  const { schedules } = useMedicineSchedules();
  const { medicines } = useMedicines({ schedules });
  const [auditLogs, setAuditLogs] = useState([]);

  useEffect(() => {
    let active = true;
    async function loadAudit() {
      if (!firebaseUser) return;
      try {
        const logs = await fetchAuditLogsForPharmacist({
          pharmacistId: firebaseUser.uid,
          isAdmin,
          pageSize: 20,
        });
        if (active) setAuditLogs(logs);
      } catch {
        // Non-fatal if audit rules not yet deployed
      }
    }
    loadAudit();
    return () => {
      active = false;
    };
  }, [firebaseUser, isAdmin]);

  const patientMap = useMemo(() => {
    const map = {};
    for (const p of patients) {
      map[p.docId || p.patientId] = p;
      if (p.patientId) map[p.patientId] = p;
    }
    return map;
  }, [patients]);

  const medicineMap = useMemo(() => {
    const map = {};
    for (const m of medicines) {
      map[m.docId || m.medicineId] = m;
      if (m.medicineId) map[m.medicineId] = m;
    }
    return map;
  }, [medicines]);

  const activeMedicineCounts = useMemo(() => {
    const counts = {};
    for (const med of medicines) {
      if (med.status === 'active') {
        counts[med.patientId] = (counts[med.patientId] || 0) + 1;
      }
    }
    return counts;
  }, [medicines]);

  const schedulesByMedicine = useMemo(() => {
    const map = {};
    for (const sch of schedules) {
      if (sch.status === 'active') {
        if (!map[sch.medicineId]) map[sch.medicineId] = [];
        map[sch.medicineId].push(sch);
      }
    }
    return map;
  }, [schedules]);

  const metrics = useMemo(
    () => computeDashboardMetrics(patients, medicines, schedules),
    [patients, medicines, schedules]
  );

  const upcomingSchedules = useMemo(
    () => buildUpcomingScheduleList(schedules, medicineMap, patientMap).slice(0, 6),
    [schedules, medicineMap, patientMap]
  );

  const recentMedicines = useMemo(() => medicines.slice(0, 5), [medicines]);

  const initials = (userProfile?.fullName || 'RX')
    .split(' ')
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="container">
      <div className="hero-banner">
        <div className="flex-row">
          {userProfile?.profileImage ? (
            <img src={userProfile.profileImage} alt={userProfile.fullName} className="avatar" />
          ) : (
            <div className="avatar" aria-hidden="true">
              {initials}
            </div>
          )}
          <div>
            <div className="flex-row" style={{ gap: '0.5rem' }}>
              <h1 style={{ margin: 0, fontSize: '1.45rem' }}>
                {userProfile?.fullName || 'Pharmacist'}
              </h1>
              <StatusBadge status="pharmacist" />
              <StatusBadge status={userProfile?.accountStatus || 'approved'} />
            </div>
            <p className="text-muted text-sm" style={{ margin: '0.25rem 0 0' }}>
              {userProfile?.pharmacyName || 'Licensed Pharmacy'} · Verified Clinical Portal
            </p>
          </div>
        </div>

        <div className="hero-actions">
          <Link to="/pharmacist/medicines/new" className="btn btn-primary btn-sm">
            <Plus size={16} />
            <span>Add Medicine</span>
          </Link>
          <Link to="/pharmacist/patients" className="btn btn-secondary btn-sm">
            <Users size={16} />
            <span>Manage Patients</span>
          </Link>
        </div>
      </div>

      {/* Summary Statistics */}
      <DashboardStats metrics={metrics} />

      <div className="dashboard-grid">
        {/* Recent Patients */}
        <RecentPatients patients={patients} activeMedicineCounts={activeMedicineCounts} />

        {/* Recently Added Medicines */}
        <section className="card">
          <div className="card-top">
            <div className="card-top-title">
              <Pill size={19} color="var(--primary)" />
              <h2>Recently Added Medicines</h2>
            </div>
            <Link to="/pharmacist/medicines" className="btn btn-ghost btn-xs">
              Manage All
            </Link>
          </div>

          <div className="card-body">
            {recentMedicines.length === 0 ? (
              <div className="section-subcard text-muted text-sm">
                No medicines recorded yet. Click <strong>Add Medicine</strong> above to enter a
                verified prescription regimen.
              </div>
            ) : (
              <ul className="activity-list">
                {recentMedicines.map((med) => {
                  const medId = med.docId || med.medicineId;
                  const patient = patientMap[med.patientId];
                  const activeTimes = [
                    ...new Set(
                      (schedulesByMedicine[medId] || []).flatMap((s) => s.scheduledTimes || [])
                    ),
                  ].sort();

                  return (
                    <li key={medId} className="activity-item">
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 700 }}>
                          <Link to={`/pharmacist/medicines/${medId}`}>
                            {med.medicineName} ({med.strength})
                          </Link>
                        </div>
                        <div className="text-muted text-sm">
                          Patient: <strong>{patient?.fullName || med.patientId}</strong> ·{' '}
                          {med.dosageInstructions}
                        </div>
                        <div className="text-muted text-sm">
                          Schedule:{' '}
                          {activeTimes.length > 0
                            ? activeTimes.map(formatTime12Hour).join(', ')
                            : med.frequency}{' '}
                          · Added {formatDateValue(med.createdAt)}
                        </div>
                      </div>
                      <StatusBadge status={med.status || 'active'} />
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>

        {/* Upcoming Schedule Overview */}
        <section className="card">
          <div className="card-top">
            <div className="card-top-title">
              <CalendarClock size={19} color="var(--primary)" />
              <h2>Upcoming Schedule Overview</h2>
            </div>
            <span className="badge badge-info">Chronological</span>
          </div>

          <div className="card-body">
            {upcomingSchedules.length === 0 ? (
              <div className="section-subcard text-muted text-sm">
                No active upcoming schedules yet. Open any active medicine to configure patient
                reminder times.
              </div>
            ) : (
              <ul className="activity-list">
                {upcomingSchedules.map((item) => (
                  <li key={item.key} className="activity-item">
                    <div>
                      <div style={{ fontWeight: 700 }}>
                        <Link to={`/pharmacist/medicines/${item.medicineId}`}>
                          {item.medicineName}
                        </Link>{' '}
                        <span className="text-muted text-sm">for {item.patientName}</span>
                      </div>
                      <div className="text-muted text-sm flex-row" style={{ gap: '0.5rem' }}>
                        <span className="time-chip">
                          <Clock size={12} /> {formatTime12Hour(item.scheduledTime)}
                        </span>
                        <span>
                          {item.scheduledDate} · {item.timezone}
                        </span>
                      </div>
                    </div>
                    <StatusBadge status={item.medicineStatus} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* Recent Activities */}
        <RecentActivities
          auditLogs={auditLogs}
          patients={patients}
          patientMap={patientMap}
        />
      </div>

      {/* Verified Credentials Strip */}
      <section className="card mt-2">
        <div className="flex-between">
          <div className="flex-row">
            <BadgeCheck size={20} color="var(--success)" />
            <div>
              <strong>{userProfile?.pharmacyName || 'Licensed Pharmacy'}</strong>
              <span className="text-muted text-sm">
                {' '}
                · License: {userProfile?.professionalInformation?.licenseNumber || '—'} ·{' '}
                {userProfile?.professionalInformation?.specialization || 'General Pharmacy'}
              </span>
            </div>
          </div>
          <StatusBadge status={userProfile?.verificationStatus || userProfile?.accountStatus} />
        </div>
      </section>

      {/* Integrated Category 2: Patient Management Section */}
      <PatientManagement embedded />
    </div>
  );
}
