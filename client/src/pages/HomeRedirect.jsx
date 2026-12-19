import { Navigate } from 'react-router-dom';
import { LoadingScreen } from '../components/common/LoadingScreen';
import { ProfileConnectionErrorCard } from '../components/protected/ProtectedRoute';
import { useAuth } from '../hooks/useAuth';
import { getDashboardPathForUser } from '../utils/validation';

export function HomeRedirect() {
  const { firebaseUser, userProfile, loading, authError, refreshProfile } = useAuth();

  if (loading) {
    return <LoadingScreen />;
  }

  if (firebaseUser && authError && !userProfile) {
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
