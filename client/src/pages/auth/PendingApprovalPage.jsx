import { useEffect, useState } from 'react';
import { Clock, LogOut, RefreshCw, User } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertBanner } from '../../components/common/AlertBanner';
import { StatusBadge } from '../../components/common/StatusBadge';
import { useAuth } from '../../hooks/useAuth';
import { logoutUser } from '../../services/authService';
import { getDashboardPathForUser } from '../../utils/validation';

export function PendingApprovalPage() {
  const { firebaseUser, userProfile, pharmacistApplication, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const [checking, setChecking] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (userProfile && userProfile.accountStatus !== 'pending') {
      navigate(getDashboardPathForUser(firebaseUser, userProfile), { replace: true });
    }
  }, [firebaseUser, userProfile, navigate]);

  const handleRefresh = async () => {
    setChecking(true);
    setNotice('');
    try {
      await refreshProfile();
      setNotice('Status refreshed. Your pharmacist application is still pending administrator review.');
    } finally {
      setChecking(false);
    }
  };

  const handleLogout = async () => {
    await logoutUser();
    navigate('/login', { replace: true });
  };

  const submittedDate = pharmacistApplication?.submittedAt?.toDate
    ? pharmacistApplication.submittedAt.toDate().toLocaleDateString()
    : 'Recently submitted';

  return (
    <div className="page-center">
      <div className="card auth-card-wide">
        <div className="card-header">
          <div className="flex-between">
            <div className="flex-row">
              <Clock size={28} color="var(--warning)" />
              <h1 className="card-title" style={{ margin: 0 }}>
                Pharmacist Account Pending Approval
              </h1>
            </div>
            <StatusBadge status={userProfile?.accountStatus || 'pending'} />
          </div>
          <p className="card-subtitle mt-1">
            To protect patient medication safety, all pharmacist accounts require manual
            verification by an authorized Medi Reminder administrator.
          </p>
        </div>

        <div className="form-stack">
          {notice && <AlertBanner type="info">{notice}</AlertBanner>}

          <div className="section-subcard">
            <ul className="info-list">
              <li className="info-row">
                <span className="info-key">Applicant Name</span>
                <span className="info-val">{userProfile?.fullName || '—'}</span>
              </li>
              <li className="info-row">
                <span className="info-key">Pharmacy Name</span>
                <span className="info-val">{userProfile?.pharmacyName || '—'}</span>
              </li>
              <li className="info-row">
                <span className="info-key">License Number</span>
                <span className="info-val">
                  {userProfile?.professionalInformation?.licenseNumber || '—'}
                </span>
              </li>
              <li className="info-row">
                <span className="info-key">Application Status</span>
                <span className="info-val">
                  <StatusBadge status={userProfile?.accountStatus || 'pending'} />
                </span>
              </li>
              <li className="info-row">
                <span className="info-key">Submitted Date</span>
                <span className="info-val">{submittedDate}</span>
              </li>
            </ul>
          </div>

          <div className="flex-row">
            <button type="button" className="btn btn-primary" onClick={handleRefresh} disabled={checking}>
              <RefreshCw size={18} />
              <span>{checking ? 'Checking...' : 'Check Approval Status'}</span>
            </button>
            <Link to="/profile" className="btn btn-secondary">
              <User size={18} />
              <span>View / Edit Profile</span>
            </Link>
            <button type="button" className="btn btn-secondary" onClick={handleLogout}>
              <LogOut size={18} />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
