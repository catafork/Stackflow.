import { ArrowLeft, ShieldOff } from 'lucide-react';
import { Link } from 'react-router-dom';
import { StatusBadge } from '../../components/common/StatusBadge';
import { useAuth } from '../../hooks/useAuth';
import { getDashboardPathForUser } from '../../utils/validation';

export function UnauthorizedPage() {
  const { firebaseUser, userProfile } = useAuth();
  const safeDestination = getDashboardPathForUser(firebaseUser, userProfile);

  return (
    <div className="page-center">
      <div className="card auth-card" style={{ textAlign: 'center' }}>
        <div style={{ display: 'inline-flex', padding: '0.85rem', borderRadius: '50%', background: 'var(--danger-bg)', color: 'var(--danger)', marginBottom: '0.75rem' }}>
          <ShieldOff size={34} />
        </div>
        <h1 className="card-title">Unauthorized Access</h1>
        <p className="card-subtitle mb-2">
          Your current account role does not have permission to view that page.
        </p>

        {userProfile?.role && (
          <div className="mb-2">
            Signed in as: <StatusBadge status={userProfile.role} />
          </div>
        )}

        <Link to={safeDestination} className="btn btn-primary btn-full">
          <ArrowLeft size={18} />
          <span>Go to My Authorized Dashboard</span>
        </Link>
      </div>
    </div>
  );
}
