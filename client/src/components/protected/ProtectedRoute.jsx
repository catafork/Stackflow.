import { Navigate, useLocation } from 'react-router-dom';
import { LogOut, RefreshCw } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { logoutUser } from '../../services/authService';
import { getDashboardPathForUser } from '../../utils/validation';
import { AlertBanner } from '../common/AlertBanner';
import { LoadingScreen } from '../common/LoadingScreen';

export function ProfileConnectionErrorCard({ authError, onRetry }) {
  const handleSignOut = async () => {
    await logoutUser();
  };

  return (
    <div className="page-center">
      <div className="card auth-card form-stack">
        <h1 className="card-title">Could Not Reach Cloud Firestore</h1>
        <AlertBanner type="danger">{authError}</AlertBanner>
        <p className="text-muted text-sm" style={{ margin: 0 }}>
          Make sure <strong>Cloud Firestore Database</strong> is created in your Firebase Console (
          <code>medi-reminder-33ffb</code>) and that <code>firestore.rules</code> are published.
        </p>
        <div className="flex-row">
          <button type="button" className="btn btn-primary" style={{ flex: 1 }} onClick={onRetry}>
            <RefreshCw size={17} />
            <span>Retry Connection</span>
          </button>
          <button type="button" className="btn btn-secondary" onClick={handleSignOut}>
            <LogOut size={17} />
            <span>Sign Out</span>
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Equal-access route guard:
 * - Enforces authentication, completed profile, email verification, and non-suspended status.
 * - NEVER restricts standard app routes based on editable profile tags
 *   (Patient / Family Member / Pharmacist).
 */
export function ProtectedRoute({
  children,
  requireVerified = true,
  requireProfileComplete = true,
  requireAdmin = false,
  allowRestricted = false,
}) {
  const { firebaseUser, userProfile, loading, authError, refreshProfile } = useAuth();
  const location = useLocation();

  if (loading) {
    return <LoadingScreen />;
  }

  if (!firebaseUser) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (authError && !userProfile) {
    return (
      <ProfileConnectionErrorCard
        authError={authError}
        onRetry={() => refreshProfile({ reloadAuth: false })}
      />
    );
  }

  if (requireProfileComplete && !userProfile) {
    return <Navigate to="/complete-profile" replace />;
  }

  if (userProfile) {
    if (!allowRestricted && userProfile.accountStatus === 'suspended') {
      return <Navigate to="/account-restricted" replace />;
    }

    if (requireVerified && !firebaseUser.emailVerified) {
      return <Navigate to="/verify-email" replace />;
    }

    if (requireAdmin && userProfile.role !== 'admin') {
      return <Navigate to="/unauthorized" replace />;
    }
  }

  return children;
}

export function GuestOnlyRoute({ children }) {
  const { firebaseUser, userProfile, loading, pendingAuthFlow, authError, refreshProfile } =
    useAuth();

  if (loading) {
    return <LoadingScreen />;
  }

  if (firebaseUser && !pendingAuthFlow) {
    if (authError && !userProfile) {
      return (
        <ProfileConnectionErrorCard
          authError={authError}
          onRetry={() => refreshProfile({ reloadAuth: false })}
        />
      );
    }
    const destination = getDashboardPathForUser(firebaseUser, userProfile);
    return <Navigate to={destination} replace />;
  }

  return children;
}
