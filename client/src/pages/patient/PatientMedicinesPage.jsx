import { useEffect, useMemo, useState } from 'react';
import { CalendarClock, CheckCircle2, Clock, Pill, Search, ShieldCheck } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { AlertBanner } from '../../components/common/AlertBanner';
import { LoadingScreen } from '../../components/common/LoadingScreen';
import { MedicineCard } from '../../components/medicines/MedicineCard';
import { useAuth } from '../../hooks/useAuth';
import { subscribeToPatientSchedules } from '../../services/medicineScheduleService';
import { subscribeToPatientMedicines } from '../../services/medicineService';
import { getOrInitializeOwnPatientRecord } from '../../services/patientService';
import {
  buildUpcomingScheduleList,
  computeMedicineOverviewStats,
  filterAndSortMedicines,
  formatTime12Hour,
  MEDICINE_STATUS_FILTERS,
} from '../../utils/medicineValidation';

export function PatientMedicinesPage() {
  const { firebaseUser, userProfile } = useAuth();
  const navigate = useNavigate();

  const [patientRecord, setPatientRecord] = useState(null);
  const [medicines, setMedicines] = useState([]);
  const [schedules, setSchedules] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  useEffect(() => {
    let active = true;
    let unsubMeds = () => {};
    let unsubSchs = () => {};

    async function init() {
      if (!firebaseUser || !userProfile) {
        setLoading(false);
        return;
      }

      setLoading(true);
      setError('');
      try {
        const record = await getOrInitializeOwnPatientRecord(firebaseUser.uid, userProfile);
        if (!active) return;
        setPatientRecord(record);

        if (!record?.docId) {
          setLoading(false);
          return;
        }

        let medsReady = false;
        let schsReady = false;
        const finishLoading = () => {
          if (active && medsReady && schsReady) setLoading(false);
        };

        unsubMeds = subscribeToPatientMedicines(
          record.docId,
          (list) => {
            if (!active) return;
            setMedicines(list);
            medsReady = true;
            finishLoading();
          },
          (err) => {
            if (!active) return;
            setError(err.message || 'Could not load your medicine records.');
            setLoading(false);
          }
        );

        unsubSchs = subscribeToPatientSchedules(
          record.docId,
          (list) => {
            if (!active) return;
            setSchedules(list);
            schsReady = true;
            finishLoading();
          },
          () => {
            schsReady = true;
            finishLoading();
          }
        );
      } catch (err) {
        if (!active) return;
        setError(err.message || 'Unable to load your patient medicine profile.');
        setLoading(false);
      }
    }

    init();
    return () => {
      active = false;
      unsubMeds();
      unsubSchs();
    };
  }, [firebaseUser, userProfile]);

  const stats = useMemo(
    () => computeMedicineOverviewStats(medicines, schedules),
    [medicines, schedules]
  );

  const medicineMap = useMemo(() => {
    const map = {};
    for (const m of medicines) {
      map[m.docId || m.medicineId] = m;
      if (m.medicineId) map[m.medicineId] = m;
    }
    return map;
  }, [medicines]);

  const upcomingSchedules = useMemo(() => {
    const pMap = patientRecord
      ? { [patientRecord.docId]: patientRecord, [patientRecord.patientId]: patientRecord }
      : {};
    return buildUpcomingScheduleList(schedules, medicineMap, pMap);
  }, [schedules, medicineMap, patientRecord]);

  const filteredMedicines = useMemo(
    () => filterAndSortMedicines(medicines, { search, statusFilter, sortBy: 'newest' }),
    [medicines, search, statusFilter]
  );

  if (loading) {
    return <LoadingScreen message="Loading your verified medicines and schedules..." />;
  }

  return (
    <div className="container">
      <div className="flex-between mb-2">
        <div>
          <h1 style={{ margin: 0, fontSize: '1.6rem' }}>My Medicines &amp; Schedules</h1>
          <p className="text-muted text-sm" style={{ margin: '0.2rem 0 0' }}>
            View your active and completed medicines, dosage instructions, and live reminder times
          </p>
        </div>
        <span className="badge badge-info">
          <ShieldCheck size={14} /> Pharmacist Managed (Read-Only)
        </span>
      </div>

      {error && (
        <div className="mb-2">
          <AlertBanner type="danger">{error}</AlertBanner>
        </div>
      )}

      {/* Patient Summary Cards */}
      <div className="stats-grid">
        <div className="stat-card" style={{ cursor: 'pointer' }} onClick={() => setStatusFilter('active')}>
          <div>
            <div className="stat-value">{stats.active}</div>
            <div className="stat-label">Active Medicines</div>
          </div>
          <span
            className="stat-icon"
            style={{ background: 'var(--success-bg)', color: 'var(--success)' }}
            aria-hidden="true"
          >
            <Pill size={21} />
          </span>
        </div>

        <div className="stat-card" style={{ cursor: 'pointer' }} onClick={() => setStatusFilter('completed')}>
          <div>
            <div className="stat-value">{stats.completed}</div>
            <div className="stat-label">Completed Courses</div>
          </div>
          <span
            className="stat-icon"
            style={{ background: 'var(--secondary-soft)', color: 'var(--secondary)' }}
            aria-hidden="true"
          >
            <CheckCircle2 size={21} />
          </span>
        </div>

        <div className="stat-card" style={{ cursor: 'pointer' }} onClick={() => setStatusFilter('discontinued')}>
          <div>
            <div className="stat-value">{stats.discontinued}</div>
            <div className="stat-label">Discontinued</div>
          </div>
          <span
            className="stat-icon"
            style={{ background: 'var(--surface-muted)', color: 'var(--text-muted)' }}
            aria-hidden="true"
          >
            <Pill size={21} />
          </span>
        </div>

        <div className="stat-card">
          <div>
            <div className="stat-value">{upcomingSchedules.length}</div>
            <div className="stat-label">Scheduled Doses</div>
          </div>
          <span
            className="stat-icon"
            style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}
            aria-hidden="true"
          >
            <CalendarClock size={21} />
          </span>
        </div>
      </div>

      {upcomingSchedules.length > 0 && (
        <section className="card mb-2 form-stack">
          <div className="flex-between">
            <div className="flex-row">
              <CalendarClock size={20} color="var(--primary)" />
              <h2 style={{ margin: 0, fontSize: '1.12rem' }}>Upcoming Daily Schedule</h2>
            </div>
            <span className="badge badge-success">Synced Live</span>
          </div>
          <ul className="activity-list">
            {upcomingSchedules.slice(0, 8).map((item) => (
              <li key={item.key} className="activity-item">
                <div>
                  <strong>{item.medicineName}</strong>{' '}
                  {item.strength && <span className="text-muted text-sm">({item.strength})</span>}
                  <div className="text-muted text-sm">
                    {item.dosageInstructions} · {item.scheduledDate} ({item.timezone})
                  </div>
                </div>
                <span className="time-chip">
                  <Clock size={12} /> {formatTime12Hour(item.scheduledTime)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card form-stack">
        <div className="form-grid-2">
          <div className="form-field">
            <label htmlFor="pat-med-search" className="form-label">
              Search My Medicines
            </label>
            <div className="search-input-wrap">
              <Search size={18} className="search-input-icon" aria-hidden="true" />
              <input
                id="pat-med-search"
                type="search"
                className="input"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by medicine name, generic name, or prescription ID..."
              />
            </div>
          </div>

          <div className="form-field">
            <label htmlFor="pat-med-status" className="form-label">
              Filter by Status
            </label>
            <select
              id="pat-med-status"
              className="select"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              {MEDICINE_STATUS_FILTERS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {filteredMedicines.length === 0 ? (
          <div className="empty-state">
            <h3 style={{ margin: '0 0 0.35rem' }}>
              {medicines.length === 0
                ? 'No medicines assigned yet'
                : 'No medicines match your current filter'}
            </h3>
            <p className="text-muted text-sm" style={{ margin: 0 }}>
              {medicines.length === 0
                ? 'Medicines and reminder schedules entered by your verified pharmacist will appear here automatically.'
                : 'Try selecting "All Statuses" or clearing your search box.'}
            </p>
          </div>
        ) : (
          <div className="dashboard-grid">
            {filteredMedicines.map((med) => {
              const medId = med.docId || med.medicineId;
              return (
                <MedicineCard
                  key={medId}
                  medicine={med}
                  schedules={schedules.filter((s) => s.medicineId === medId)}
                  actionLabel="Open Medicine Details"
                  onView={() => navigate(`/patient/medicines/${medId}`)}
                />
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
