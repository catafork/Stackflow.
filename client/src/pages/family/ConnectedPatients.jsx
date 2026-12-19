import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Search, ShieldCheck, Users } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertBanner } from '../../components/common/AlertBanner';
import { StatusBadge } from '../../components/common/StatusBadge';
import { PatientCard } from '../../components/patients/PatientCard';
import { useAuth } from '../../hooks/useAuth';
import { getAuthorizedPatientsForFamily } from '../../services/patientService';

export function ConnectedPatients({ embedded = false }) {
  const { firebaseUser } = useAuth();
  const navigate = useNavigate();

  const [entries, setEntries] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadConnected = useCallback(async () => {
    if (!firebaseUser) return;
    setLoading(true);
    setError('');
    try {
      const results = await getAuthorizedPatientsForFamily(firebaseUser.uid);
      setEntries(results);
    } catch (err) {
      setError(err.message || 'Unable to load authorized connected patients.');
    } finally {
      setLoading(false);
    }
  }, [firebaseUser]);

  useEffect(() => {
    loadConnected();
  }, [loadConnected]);

  const activeEntries = useMemo(
    () =>
      entries.filter(
        (item) => item.patient && ['active', 'approved'].includes(item.access?.accessStatus)
      ),
    [entries]
  );

  const inactiveAccessEntries = useMemo(
    () =>
      entries.filter((item) => !['active', 'approved'].includes(item.access?.accessStatus)),
    [entries]
  );

  const filteredActive = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return activeEntries;
    return activeEntries.filter(({ patient, access }) => {
      const name = (patient?.fullName || '').toLowerCase();
      const pid = (patient?.patientId || '').toLowerCase();
      const rel = (access?.relationship || '').toLowerCase();
      return name.includes(q) || pid.includes(q) || rel.includes(q);
    });
  }, [activeEntries, search]);

  const Wrapper = embedded ? 'section' : 'div';
  const wrapperClass = embedded ? '' : 'container';

  return (
    <Wrapper className={wrapperClass}>
      <div className="flex-between mb-2">
        <div>
          {embedded ? (
            <h2 style={{ margin: 0, fontSize: '1.25rem' }}>
              Authorized Connected Patients ({activeEntries.length})
            </h2>
          ) : (
            <h1 style={{ margin: 0, fontSize: '1.6rem' }}>Connected Patients</h1>
          )}
          <p className="text-muted text-sm" style={{ margin: '0.2rem 0 0' }}>
            Read-only access to loved ones who have granted you authorized care permissions
          </p>
        </div>

        <div className="flex-row">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={loadConnected}
            disabled={loading}
          >
            <RefreshCw size={16} />
            <span>Refresh</span>
          </button>
          {!embedded && (
            <Link to="/dashboard/family" className="btn btn-primary btn-sm">
              Connect Another Patient
            </Link>
          )}
        </div>
      </div>

      {error && (
        <div className="mb-2">
          <AlertBanner type="danger">{error}</AlertBanner>
        </div>
      )}

      {activeEntries.length > 1 && (
        <div className="card mb-2">
          <div className="form-field">
            <label htmlFor="family-patient-search" className="form-label">
              Filter Connected Patients
            </label>
            <div className="search-input-wrap">
              <Search size={18} className="search-input-icon" aria-hidden="true" />
              <input
                id="family-patient-search"
                type="search"
                className="input"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by patient name, Patient ID, or relationship..."
              />
            </div>
          </div>
        </div>
      )}

      {loading ? (
        <div className="card flex-row">
          <span className="spinner" />
          <span className="text-muted">Loading authorized patient profiles...</span>
        </div>
      ) : filteredActive.length === 0 ? (
        <div className="empty-state">
          <div
            style={{
              display: 'inline-flex',
              padding: '0.75rem',
              borderRadius: '50%',
              background: 'var(--primary-soft)',
              color: 'var(--primary)',
              marginBottom: '0.75rem',
            }}
          >
            <Users size={28} />
          </div>
          <h3 style={{ margin: '0 0 0.35rem' }}>
            {activeEntries.length === 0
              ? 'No authorized patient profiles yet'
              : 'No connected patients match your search'}
          </h3>
          <p className="text-muted text-sm" style={{ margin: '0 auto', maxWidth: 460 }}>
            {activeEntries.length === 0
              ? 'Patient privacy is strictly protected. Ask your loved one for a Care Invite Code on their Patient Dashboard and wait for their approval to view their care profile here.'
              : 'Try a different name or clear the search input.'}
          </p>
        </div>
      ) : (
        <div className="dashboard-grid">
          {filteredActive.map(({ patient, assignedPharmacist, access }) => (
            <PatientCard
              key={patient.docId || patient.patientId}
              patient={patient}
              assignedPharmacist={assignedPharmacist}
              accessStatus={access?.accessStatus || 'active'}
              relationship={access?.relationship || ''}
              actionLabel="View Authorized Details"
              onView={(p) => navigate(`/family/patients/${p.docId || p.patientId}`)}
            />
          ))}
        </div>
      )}

      {inactiveAccessEntries.length > 0 && (
        <div className="card mt-2">
          <div className="flex-row mb-1">
            <ShieldCheck size={18} color="var(--text-muted)" />
            <h3 style={{ margin: 0, fontSize: '1.02rem' }}>Other Connection Statuses</h3>
          </div>
          <ul className="info-list">
            {inactiveAccessEntries.map(({ access }) => (
              <li key={access.id} className="info-row">
                <div>
                  <strong>Patient {access.patientId}</strong>{' '}
                  <span className="text-muted text-sm">({access.relationship || 'Family'})</span>
                </div>
                <StatusBadge status={access.accessStatus} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </Wrapper>
  );
}
