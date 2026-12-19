import { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  Check,
  ClipboardCheck,
  Copy,
  KeyRound,
  PhoneCall,
  Pill,
  ShieldCheck,
  User,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertBanner } from '../../components/common/AlertBanner';
import { StatusBadge } from '../../components/common/StatusBadge';
import { MedicineCard } from '../../components/medicines/MedicineCard';
import { useAuth } from '../../hooks/useAuth';
import { subscribeToPatientSchedules } from '../../services/medicineScheduleService';
import { subscribeToPatientMedicines } from '../../services/medicineService';
import {
  getOrInitializeOwnPatientRecord,
  getPharmacistSummary,
  upsertPatientAccessRecord,
} from '../../services/patientService';
import {
  generateCareInviteCode,
  getActiveCareInvites,
  getCareConnectionsForUser,
  respondToCareConnection,
} from '../../services/userService';
import { formatEmergencyContactText } from '../../utils/patientValidation';
import { calculateProfileCompleteness } from '../../utils/validation';

export function PatientDashboard() {
  const { firebaseUser, userProfile, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const [invites, setInvites] = useState([]);
  const [connections, setConnections] = useState([]);
  const [patientRecord, setPatientRecord] = useState(null);
  const [assignedPharmacist, setAssignedPharmacist] = useState(null);
  const [myMedicines, setMyMedicines] = useState([]);
  const [mySchedules, setMySchedules] = useState([]);
  const [generating, setGenerating] = useState(false);
  const [actionId, setActionId] = useState('');
  const [copiedText, setCopiedText] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadCareData = useCallback(async () => {
    if (!firebaseUser) return;
    try {
      const [activeInvites, allConns, record] = await Promise.all([
        getActiveCareInvites(firebaseUser.uid).catch(() => []),
        getCareConnectionsForUser(firebaseUser.uid, 'patient').catch(() => []),
        userProfile
          ? getOrInitializeOwnPatientRecord(firebaseUser.uid, userProfile).catch(() => null)
          : Promise.resolve(null),
      ]);
      setInvites(activeInvites);
      setConnections(allConns);
      setPatientRecord(record);

      if (record?.assignedPharmacistId) {
        const pharm = await getPharmacistSummary(record.assignedPharmacistId).catch(() => null);
        setAssignedPharmacist(pharm);
      } else {
        setAssignedPharmacist(null);
      }
    } catch {
      // Non-blocking if rules aren't deployed yet
    }
  }, [firebaseUser, userProfile]);

  useEffect(() => {
    loadCareData();
  }, [loadCareData]);

  // Real-time subscription so pharmacist medicine & schedule updates reflect immediately
  useEffect(() => {
    if (!patientRecord?.docId) return undefined;
    const unsubMeds = subscribeToPatientMedicines(patientRecord.docId, setMyMedicines, () => {});
    const unsubSchs = subscribeToPatientSchedules(patientRecord.docId, setMySchedules, () => {});
    return () => {
      unsubMeds();
      unsubSchs();
    };
  }, [patientRecord?.docId]);

  const handleCopy = async (text, label) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedText(label);
      setTimeout(() => setCopiedText(''), 2000);
    } catch {
      setError('Could not copy automatically. Please select and copy manually.');
    }
  };

  const handleGenerateInvite = async () => {
    setError('');
    setNotice('');
    setGenerating(true);
    try {
      const created = await generateCareInviteCode(
        firebaseUser.uid,
        userProfile?.fullName || 'Patient'
      );
      setNotice(`Care invite code ${created.inviteCode} created (valid for 48 hours).`);
      await loadCareData();
    } catch (err) {
      setError(err.message || 'Could not create care invite code.');
    } finally {
      setGenerating(false);
    }
  };

  const handleConnectionDecision = async (conn, decision) => {
    setError('');
    setNotice('');
    setActionId(conn.id);
    try {
      await respondToCareConnection(conn.id, firebaseUser.uid, conn.familyId, decision);

      const resolvedPatientDocId = patientRecord?.docId || firebaseUser.uid;
      await upsertPatientAccessRecord({
        patientDocId: resolvedPatientDocId,
        patientUserId: firebaseUser.uid,
        familyMemberId: conn.familyId,
        familyName: conn.familyName || '',
        familyEmail: conn.familyEmail || '',
        relationship: conn.relationship || 'Family Member',
        accessStatus: decision === 'approved' ? 'active' : decision,
        grantedBy: firebaseUser.uid,
      }).catch(() => {});

      setNotice(
        decision === 'approved'
          ? `${conn.familyName} now has authorized access to support your care.`
          : `Connection with ${conn.familyName} was updated.`
      );
      await Promise.all([loadCareData(), refreshProfile({ reloadAuth: false })]);
    } catch (err) {
      setError(err.message || 'Failed to update family connection.');
    } finally {
      setActionId('');
    }
  };

  const completeness = calculateProfileCompleteness(userProfile);
  const initials = (userProfile?.fullName || 'P')
    .split(' ')
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const pendingConnections = connections.filter((c) => c.status === 'pending');
  const approvedConnections = connections.filter((c) => c.status === 'approved');
  const activeMedicines = myMedicines.filter((m) => m.status === 'active');
  const displayPatientId = patientRecord?.patientId || firebaseUser?.uid || '';
  const emergencySummary = patientRecord?.emergencyContact
    ? formatEmergencyContactText(patientRecord.emergencyContact)
    : userProfile?.emergencyContact || 'Not set';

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
                Hello, {userProfile?.fullName || 'Patient'}
              </h1>
              <StatusBadge status="patient" />
              <StatusBadge status={patientRecord?.status || userProfile?.accountStatus || 'active'} />
            </div>
            <p className="text-muted text-sm" style={{ margin: '0.25rem 0 0' }}>
              Patient Care Portal · Track your medicines, schedules, and trusted family circle
            </p>
          </div>
        </div>

        <div className="hero-actions">
          <Link to="/patient/medicines" className="btn btn-primary btn-sm">
            <Pill size={16} />
            <span>My Medicines</span>
          </Link>
          <Link to="/patient/profile" className="btn btn-secondary btn-sm">
            <ClipboardCheck size={16} />
            <span>Health Profile</span>
          </Link>
        </div>
      </div>

      {error && (
        <div className="mb-2">
          <AlertBanner type="danger">{error}</AlertBanner>
        </div>
      )}
      {notice && (
        <div className="mb-2">
          <AlertBanner type="success">{notice}</AlertBanner>
        </div>
      )}

      <div className="dashboard-grid">
        {/* Card 1: Personal Patient Summary */}
        <section className="card">
          <div className="card-top">
            <div className="card-top-title">
              <User size={19} color="var(--primary)" />
              <h2>Personal Patient Summary</h2>
            </div>
            <span className="badge badge-info">{completeness.percent}% Complete</span>
          </div>

          <div className="card-body">
            <div>
              <div className="progress-track">
                <div className="progress-fill" style={{ width: `${completeness.percent}%` }} />
              </div>
              {completeness.missing.length > 0 ? (
                <p className="text-muted text-sm mt-1" style={{ marginBottom: 0 }}>
                  Recommended next: add {completeness.missing.join(', ')}.
                </p>
              ) : (
                <p
                  className="text-sm mt-1"
                  style={{ color: 'var(--success)', fontWeight: 600, marginBottom: 0 }}
                >
                  Your patient profile is 100% complete!
                </p>
              )}
            </div>

            <ul className="info-list">
              <li className="info-row">
                <span className="info-key">Patient ID</span>
                <span className="info-val">
                  <span className="code-copy-row">
                    <span className="code-copy-value" title={displayPatientId}>
                      {displayPatientId}
                    </span>
                    <button
                      type="button"
                      className="btn btn-secondary btn-xs"
                      onClick={() => handleCopy(displayPatientId, 'uid')}
                    >
                      {copiedText === 'uid' ? <Check size={13} /> : <Copy size={13} />}
                      <span>{copiedText === 'uid' ? 'Copied' : 'Copy'}</span>
                    </button>
                  </span>
                </span>
              </li>
              <li className="info-row">
                <span className="info-key">Phone Number</span>
                <span className="info-val">
                  {patientRecord?.phoneNumber || userProfile?.phoneNumber || 'Not set'}
                </span>
              </li>
              <li className="info-row">
                <span className="info-key">Date of Birth</span>
                <span className="info-val">
                  {patientRecord?.dateOfBirth || userProfile?.dateOfBirth || 'Not set'}
                </span>
              </li>
              <li className="info-row">
                <span className="info-key">Emergency Contact</span>
                <span className="info-val">
                  {emergencySummary !== 'Not set' ? (
                    <span className="flex-row" style={{ gap: '0.35rem', justifyContent: 'flex-end' }}>
                      <PhoneCall size={14} />
                      {emergencySummary}
                    </span>
                  ) : (
                    'Not set'
                  )}
                </span>
              </li>
            </ul>
          </div>

          <div className="card-footer">
            <Link to="/patient/profile" className="btn btn-secondary btn-sm">
              <ClipboardCheck size={15} />
              <span>Manage Health Profile</span>
            </Link>
          </div>
        </section>

        {/* Card 2: My Medicines & Schedules */}
        <section className="card">
          <div className="card-top">
            <div className="card-top-title">
              <Pill size={19} color="var(--primary)" />
              <h2>My Medicines &amp; Schedules</h2>
            </div>
            <span className="badge badge-success">{activeMedicines.length} Active</span>
          </div>

          <div className="card-body">
            {activeMedicines.length === 0 ? (
              <div className="section-subcard text-muted text-sm">
                No active medicines have been added by your pharmacist yet. Once your pharmacist
                enters verified prescriptions and schedules, they will appear here live.
              </div>
            ) : (
              <div className="form-stack" style={{ gap: '0.75rem' }}>
                {activeMedicines.slice(0, 3).map((med) => (
                  <MedicineCard
                    key={med.docId || med.medicineId}
                    medicine={med}
                    schedules={mySchedules.filter(
                      (s) => s.medicineId === (med.docId || med.medicineId)
                    )}
                    actionLabel="View Details"
                    onView={(m) => navigate(`/patient/medicines/${m.docId || m.medicineId}`)}
                  />
                ))}
              </div>
            )}

            <div className="section-subcard text-sm flex-row" style={{ marginTop: 'auto' }}>
              <ShieldCheck size={17} color="var(--success)" />
              <span>Synced live from your verified pharmacist&apos;s records (Read-Only)</span>
            </div>
          </div>

          <div className="card-footer">
            <Link to="/patient/medicines" className="btn btn-primary btn-sm">
              <Pill size={15} />
              <span>View All Medicines ({myMedicines.length})</span>
            </Link>
          </div>
        </section>

        {/* Card 3: Family Care Circle */}
        <section className="card">
          <div className="card-top">
            <div className="card-top-title">
              <Users size={19} color="var(--primary)" />
              <h2>Family Care Circle</h2>
            </div>
            <span className="badge badge-neutral">{approvedConnections.length} Connected</span>
          </div>

          <div className="card-body">
            <p className="text-muted text-sm" style={{ margin: 0 }}>
              Share a private Care Invite Code with trusted family members so they can request
              read-only access to support your medicine schedule.
            </p>

            {invites.length > 0 && (
              <div className="section-subcard form-stack" style={{ gap: '0.5rem' }}>
                <strong className="text-sm">Active Invite Codes (48h)</strong>
                {invites.map((inv) => (
                  <div key={inv.inviteCode} className="flex-between">
                    <span className="code-copy-row">
                      <span
                        className="code-copy-value"
                        style={{ letterSpacing: '0.08em', fontSize: '0.92rem' }}
                      >
                        {inv.inviteCode}
                      </span>
                      <button
                        type="button"
                        className="btn btn-secondary btn-xs"
                        onClick={() => handleCopy(inv.inviteCode, inv.inviteCode)}
                      >
                        {copiedText === inv.inviteCode ? <Check size={13} /> : <Copy size={13} />}
                        <span>{copiedText === inv.inviteCode ? 'Copied' : 'Copy'}</span>
                      </button>
                    </span>
                    <StatusBadge status="active" />
                  </div>
                ))}
              </div>
            )}

            {pendingConnections.length > 0 && (
              <div className="section-subcard form-stack" style={{ gap: '0.6rem' }}>
                <strong className="text-sm">Pending Approval Requests</strong>
                {pendingConnections.map((conn) => (
                  <div key={conn.id} className="flex-between">
                    <div>
                      <div style={{ fontWeight: 600 }}>{conn.familyName}</div>
                      <div className="text-muted text-sm">
                        {conn.relationship || 'Family Member'} · {conn.familyEmail}
                      </div>
                    </div>
                    <div className="flex-row" style={{ gap: '0.4rem' }}>
                      <button
                        type="button"
                        className="btn btn-primary btn-xs"
                        disabled={actionId === conn.id}
                        onClick={() => handleConnectionDecision(conn, 'approved')}
                      >
                        <UserCheck size={14} />
                        <span>Approve</span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-xs"
                        disabled={actionId === conn.id}
                        onClick={() => handleConnectionDecision(conn, 'declined')}
                      >
                        <X size={14} />
                        <span>Decline</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div>
              <strong className="text-sm">
                Authorized Family Members ({approvedConnections.length})
              </strong>
              {approvedConnections.length === 0 ? (
                <p className="text-muted text-sm mt-1" style={{ marginBottom: 0 }}>
                  No family members connected yet. Generate an invite code below whenever you are
                  ready.
                </p>
              ) : (
                <ul className="info-list mt-1">
                  {approvedConnections.map((conn) => (
                    <li key={conn.id} className="info-row">
                      <div>
                        <strong>{conn.familyName}</strong>{' '}
                        <span className="text-muted text-sm">({conn.relationship || 'Family'})</span>
                      </div>
                      <button
                        type="button"
                        className="btn btn-danger-outline btn-xs"
                        disabled={actionId === conn.id}
                        onClick={() => handleConnectionDecision(conn, 'revoked')}
                      >
                        Revoke
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="card-footer">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={handleGenerateInvite}
              disabled={generating}
            >
              <KeyRound size={15} />
              <span>{generating ? 'Creating Code...' : 'Generate Invite Code'}</span>
            </button>
          </div>
        </section>

        {/* Card 4: Assigned Pharmacist */}
        <section className="card">
          <div className="card-top">
            <div className="card-top-title">
              <Building2 size={19} color="var(--primary)" />
              <h2>Assigned Pharmacist</h2>
            </div>
            <StatusBadge status={assignedPharmacist ? 'approved' : 'pending'} />
          </div>

          <div className="card-body">
            {assignedPharmacist ? (
              <ul className="info-list">
                <li className="info-row">
                  <span className="info-key">Pharmacist</span>
                  <span className="info-val">{assignedPharmacist.fullName}</span>
                </li>
                <li className="info-row">
                  <span className="info-key">Pharmacy</span>
                  <span className="info-val">{assignedPharmacist.pharmacyName}</span>
                </li>
                <li className="info-row">
                  <span className="info-key">Phone</span>
                  <span className="info-val">{assignedPharmacist.phoneNumber || '—'}</span>
                </li>
                <li className="info-row">
                  <span className="info-key">Email</span>
                  <span className="info-val">{assignedPharmacist.email || '—'}</span>
                </li>
              </ul>
            ) : (
              <div className="section-subcard text-muted text-sm">
                No pharmacist is assigned yet. Once an authorized pharmacist manages your care plan,
                their verified pharmacy details will appear here automatically.
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
