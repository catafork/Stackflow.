import { useCallback, useEffect, useState } from 'react';
import { Ban, CheckCircle2, RefreshCw, Shield, Users, XCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { collection, doc, getDocs, serverTimestamp, writeBatch } from 'firebase/firestore';
import { AlertBanner } from '../../components/common/AlertBanner';
import { StatusBadge } from '../../components/common/StatusBadge';
import { db } from '../../firebase/firebaseConfig';
import { useAuth } from '../../hooks/useAuth';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api';

export function AdminDashboard() {
  const { firebaseUser, userProfile } = useAuth();
  const [applications, setApplications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [notesByUid, setNotesByUid] = useState({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadApplications = useCallback(async () => {
    if (!firebaseUser) return;
    setLoading(true);
    setError('');
    try {
      const token = await firebaseUser.getIdToken();
      const res = await fetch(`${API_BASE_URL}/admin/pharmacist-applications`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setApplications(data.applications || []);
        setLoading(false);
        return;
      }
    } catch {
      // Fallback to Firestore admin-ruled read if server Admin SDK isn't configured
    }

    try {
      const snap = await getDocs(collection(db, 'pharmacistApplications'));
      setApplications(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    } catch (err) {
      setError(err.message || 'Unable to load pharmacist applications.');
    } finally {
      setLoading(false);
    }
  }, [firebaseUser]);

  useEffect(() => {
    loadApplications();
  }, [loadApplications]);

  const handleStatusUpdate = async (userId, status) => {
    setError('');
    setNotice('');
    setBusyId(userId);
    const reviewNotes = notesByUid[userId] || '';

    try {
      const token = await firebaseUser.getIdToken();
      const res = await fetch(`${API_BASE_URL}/admin/pharmacist-applications/${userId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status, reviewNotes }),
      });

      if (res.ok) {
        setNotice(`Pharmacist status updated to "${status}".`);
        await loadApplications();
        return;
      }

      const payload = await res.json().catch(() => ({}));
      if (payload.code !== 'ADMIN_SDK_UNCONFIGURED' && res.status !== 503) {
        throw new Error(payload.error || 'Failed to update status.');
      }

      // Direct Firestore update protected by isAdmin() security rule
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', userId), {
        accountStatus: status,
        verificationStatus: status,
        reviewNotes,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'pharmacistApplications', userId), {
        verificationStatus: status,
        reviewNotes,
        reviewedBy: firebaseUser.uid,
        reviewedAt: serverTimestamp(),
      });
      await batch.commit();

      setNotice(`Pharmacist status updated to "${status}".`);
      await loadApplications();
    } catch (err) {
      setError(err.message || 'Failed to update pharmacist application.');
    } finally {
      setBusyId('');
    }
  };

  return (
    <div className="container">
      <div className="hero-banner">
        <div>
          <div className="flex-row" style={{ gap: '0.5rem' }}>
            <Shield size={24} color="var(--primary)" />
            <h1 style={{ margin: 0, fontSize: '1.45rem' }}>Administrator Review Portal</h1>
            <StatusBadge status="admin" />
          </div>
          <p className="text-muted" style={{ margin: '0.25rem 0 0' }}>
            Signed in as {userProfile?.fullName} · Trusted pharmacist verification workflow
          </p>
        </div>

        <div className="flex-row">
          <Link to="/pharmacist/patients" className="btn btn-primary btn-sm">
            <Users size={16} />
            <span>All Patients</span>
          </Link>
          <button type="button" className="btn btn-secondary btn-sm" onClick={loadApplications}>
            <RefreshCw size={16} />
            <span>Refresh List</span>
          </button>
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

      {loading ? (
        <div className="card">Loading pharmacist applications...</div>
      ) : applications.length === 0 ? (
        <div className="card text-muted">No pharmacist applications submitted yet.</div>
      ) : (
        <div className="form-stack">
          {applications.map((app) => (
            <div key={app.userId} className="card">
              <div className="flex-between mb-1">
                <div>
                  <h2 style={{ margin: 0, fontSize: '1.15rem' }}>{app.fullName}</h2>
                  <div className="text-muted text-sm">
                    {app.email} · {app.phoneNumber}
                  </div>
                </div>
                <StatusBadge status={app.verificationStatus} />
              </div>

              <div className="section-subcard text-sm mb-2">
                <div>
                  <strong>Pharmacy:</strong> {app.pharmacyName}
                </div>
                <div>
                  <strong>License:</strong> {app.professionalInformation?.licenseNumber || '—'}
                  {app.professionalInformation?.specialization
                    ? ` · ${app.professionalInformation.specialization}`
                    : ''}
                </div>
              </div>

              <div className="form-field mb-2">
                <label htmlFor={`note-${app.userId}`} className="form-label">
                  Review Notes (Optional)
                </label>
                <input
                  id={`note-${app.userId}`}
                  type="text"
                  className="input"
                  value={notesByUid[app.userId] ?? app.reviewNotes ?? ''}
                  onChange={(e) =>
                    setNotesByUid((prev) => ({ ...prev, [app.userId]: e.target.value }))
                  }
                  placeholder="Reason for approval, rejection, or suspension"
                />
              </div>

              <div className="flex-row">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={busyId === app.userId}
                  onClick={() => handleStatusUpdate(app.userId, 'approved')}
                >
                  <CheckCircle2 size={16} />
                  <span>Approve</span>
                </button>
                <button
                  type="button"
                  className="btn btn-danger-outline btn-sm"
                  disabled={busyId === app.userId}
                  onClick={() => handleStatusUpdate(app.userId, 'rejected')}
                >
                  <XCircle size={16} />
                  <span>Reject</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={busyId === app.userId}
                  onClick={() => handleStatusUpdate(app.userId, 'suspended')}
                >
                  <Ban size={16} />
                  <span>Suspend</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
