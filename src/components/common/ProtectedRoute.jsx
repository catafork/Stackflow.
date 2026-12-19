import { Navigate, Outlet } from 'react-router-dom';
import { AlertTriangle, LogOut, RefreshCw } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import LoadingScreen from './LoadingScreen';
import Navbar from './Navbar';
import '../../styles/loading.css';

const VALID_ROLES = ['patient', 'pharmacist', 'family'];

function SharedStateCard({ title, message, onRetry, onLogout }) {
  return (
    <div className="shared-state-page" role="alert">
      <div className="shared-state-card">
        <div className="shared-state-icon" aria-hidden="true">
          <AlertTriangle size={28} />
        </div>
        <h1 className="shared-state-title">{title}</h1>
        <p className="shared-state-message">{message}</p>
        <div className="shared-state-actions">
          {onRetry && (
            <button type="button" className="shared-btn-primary" onClick={onRetry}>
              <RefreshCw size={16} aria-hidden="true" />
              <span>Retry</span>
            </button>
          )}
          {onLogout && (
            <button type="button" className="shared-btn-secondary" onClick={onLogout}>
              <LogOut size={16} aria-hidden="true" />
              <span>Sign Out</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default function ProtectedRoute({ allowedRoles }) {
  const { user, profile, loading, error, profileStatus, logout } = useAuth();

  if (loading) {
    return <LoadingScreen message="Checking your session..." />;
  }

  if (!user) {
    if (error) {
      return (
        <SharedStateCard
          title="Configuration Error"
          message={error}
          onRetry={() => window.location.reload()}
        />
      );
    }
    return <Navigate to="/login" replace />;
  }

  if (profileStatus === 'error' || (error && !profile)) {
    return (
      <SharedStateCard
        title="Unable to Load Profile"
        message={error || 'We could not load your account profile right now.'}
        onRetry={() => window.location.reload()}
        onLogout={logout}
      />
    );
  }

  if (profileStatus === 'missing' || !profile) {
    return <Navigate to="/complete-profile" replace />;
  }

  if (!VALID_ROLES.includes(profile.role)) {
    return (
      <SharedStateCard
        title="Invalid Account Role"
        message="Your account does not have a recognized role assigned. Please sign out or contact your administrator."
        onLogout={logout}
      />
    );
  }

  if (allowedRoles && !allowedRoles.includes(profile.role)) {
    return <Navigate to={`/${profile.role}`} replace />;
  }

  return (
    <div className="shared-app-shell">
      <Navbar />
      <main className="shared-main-content">
        <Outlet />
      </main>
    </div>
  );
}
