import { useCallback, useEffect, useState } from 'react';
import { HeartHandshake, Link2, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import { AlertBanner } from '../../components/common/AlertBanner';
import { StatusBadge } from '../../components/common/StatusBadge';
import { useAuth } from '../../hooks/useAuth';
import {
  connectFamilyWithInviteCode,
  getCareConnectionsForUser,
} from '../../services/userService';
import { ConnectedPatients } from '../family/ConnectedPatients';

export function FamilyDashboard() {
  const { firebaseUser, userProfile } = useAuth();

  const [inviteCode, setInviteCode] = useState('');
  const [relationship, setRelationship] = useState(userProfile?.relationship || '');
  const [connections, setConnections] = useState([]);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);

  const loadData = useCallback(async () => {
    if (!firebaseUser) return;
    try {
      const myConnections = await getCareConnectionsForUser(firebaseUser.uid, 'family_member');
      setConnections(myConnections);
    } catch {
      // Non-fatal if rules not yet deployed
    }
  }, [firebaseUser]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleConnect = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (!inviteCode.trim()) {
      setError('Please enter the 8-character Care Invite Code from your loved one.');
      return;
    }

    setConnecting(true);
    try {
      const idToken = await firebaseUser.getIdToken();
      const res = await connectFamilyWithInviteCode({
        idToken,
        familyId: firebaseUser.uid,
        familyName: userProfile?.fullName || firebaseUser.displayName || 'Family Member',
        familyEmail: firebaseUser.email,
        relationship: relationship || userProfile?.relationship || 'Family Member',
        inviteCode,
      });
      setSuccess(res.message);
      setInviteCode('');
      await loadData();
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setError(err.message || 'Unable to connect using that invite code.');
    } finally {
      setConnecting(false);
    }
  };

  const initials = (userProfile?.fullName || 'F')
    .split(' ')
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const pendingRequests = connections.filter((c) => c.status === 'pending');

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
                Welcome, {userProfile?.fullName || 'Family Member'}
              </h1>
              <StatusBadge status="family_member" />
              <StatusBadge status={userProfile?.accountStatus || 'active'} />
            </div>
            <p className="text-muted text-sm" style={{ margin: '0.25rem 0 0' }}>
              Family Care Portal · Support authorized loved ones safely and remotely
            </p>
          </div>
        </div>

        <div className="hero-actions">
          <Link to="/family/patients" className="btn btn-primary btn-sm">
            <Users size={16} />
            <span>Connected Patients</span>
          </Link>
        </div>
      </div>

      <div className="form-stack" style={{ gap: '1.5rem' }}>
        <ConnectedPatients key={refreshKey} embedded />

        <section className="card">
          <div className="card-top">
            <div className="card-top-title">
              <Link2 size={19} color="var(--primary)" />
              <h2>Connect with a Patient</h2>
            </div>
            <span className="badge badge-info">Requires Patient Consent</span>
          </div>

          <div className="card-body">
            <p className="text-muted text-sm" style={{ margin: 0 }}>
              Ask your family member to generate a Care Invite Code on their Patient Dashboard, then
              enter it below. Access requires patient authorization and remains read-only.
            </p>

            <form className="form-stack" onSubmit={handleConnect}>
              {error && <AlertBanner type="danger">{error}</AlertBanner>}
              {success && <AlertBanner type="success">{success}</AlertBanner>}

              <div className="form-grid-2">
                <div className="form-field">
                  <label htmlFor="invite-code" className="form-label">
                    Care Invite Code
                  </label>
                  <input
                    id="invite-code"
                    type="text"
                    className="input"
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                    placeholder="e.g., A8K4M2P9"
                    maxLength={12}
                  />
                </div>

                <div className="form-field">
                  <label htmlFor="family-rel" className="form-label">
                    Your Relationship
                  </label>
                  <input
                    id="family-rel"
                    type="text"
                    className="input"
                    value={relationship}
                    onChange={(e) => setRelationship(e.target.value)}
                    placeholder="e.g., Daughter, Son, Spouse"
                  />
                </div>
              </div>

              <div className="form-actions">
                <button type="submit" className="btn btn-primary" disabled={connecting}>
                  <HeartHandshake size={18} />
                  <span>{connecting ? 'Connecting...' : 'Request / Link Patient'}</span>
                </button>
              </div>
            </form>

            {pendingRequests.length > 0 && (
              <div className="section-subcard mt-1">
                <strong className="text-sm">Pending Patient Approvals</strong>
                <ul className="info-list mt-1">
                  {pendingRequests.map((req) => (
                    <li key={req.id} className="info-row">
                      <span>{req.patientName}</span>
                      <StatusBadge status="pending" />
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
