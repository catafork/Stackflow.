import { LogOut, ShieldAlert } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { AlertBanner } from '../../components/common/AlertBanner';
import { StatusBadge } from '../../components/common/StatusBadge';
import { useAuth } from '../../hooks/useAuth';
import { logoutUser } from '../../services/authService';

export function AccountRestrictedPage() {
  const { userProfile, pharmacistApplication } = useAuth();
  const navigate = useNavigate();

  const status = userProfile?.accountStatus || 'suspended';
  const reason =
    userProfile?.restrictionReason ||
    userProfile?.reviewNotes ||
    pharmacistApplication?.reviewNotes ||
    '';

  const handleLogout = async () => {
    await logoutUser();
    navigate('/login', { replace: true });
  };

  return (
    <div className="page-center">
      <div className="card auth-card">
        <div className="card-header" style={{ textAlign: 'center' }}>
          <div style={{ display: 'inline-flex', padding: '0.85rem', borderRadius: '50%', background: 'var(--danger-bg)', color: 'var(--danger)', marginBottom: '0.75rem' }}>
            <ShieldAlert size={34} />
          </div>
          <h1 className="card-title">
            {status === 'rejected' ? 'Application Not Approved' : 'Account Access Restricted'}
          </h1>
          <div style={{ marginTop: '0.4rem' }}>
            <StatusBadge status={status} />
          </div>
        </div>

        <div className="form-stack">
          <AlertBanner type="danger">
            {status === 'rejected'
              ? 'Your pharmacist verification request was not approved. Protected clinical features cannot be accessed with this status.'
              : 'Your Medi Reminder account is currently suspended and cannot access dashboards or sensitive care records.'}
          </AlertBanner>

          {reason && (
            <div className="section-subcard text-sm">
              <strong>Administrator Note:</strong>
              <p style={{ margin: '0.35rem 0 0' }}>{reason}</p>
            </div>
          )}

          <p className="text-muted text-sm" style={{ margin: 0 }}>
            If you believe this is a mistake or need your credentials reviewed again, please
            contact your Medi Reminder system administrator.
          </p>

          <button type="button" className="btn btn-primary btn-full" onClick={handleLogout}>
            <LogOut size={18} />
            <span>Sign Out</span>
          </button>
        </div>
      </div>
    </div>
  );
}
