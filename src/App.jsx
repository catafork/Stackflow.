import { Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import DashboardBoundary from './components/common/DashboardBoundary';
import LoadingScreen from './components/common/LoadingScreen';
import ProtectedRoute from './components/common/ProtectedRoute';
import CompleteProfile from './pages/CompleteProfile';
import ForgotPassword from './pages/ForgotPassword';
import Login from './pages/Login';
import Register from './pages/Register';
import './App.css';

const VALID_ROLES = ['patient', 'pharmacist', 'family'];

function PublicOnlyRoute() {
  const { user, profile, loading, profileStatus } = useAuth();

  if (loading) {
    return <LoadingScreen message="Checking your session..." />;
  }

  if (user) {
    if (profileStatus === 'missing') {
      return <Navigate to="/complete-profile" replace />;
    }
    if (profile && VALID_ROLES.includes(profile.role)) {
      return <Navigate to={`/${profile.role}`} replace />;
    }
    if (profileStatus === 'error') {
      return <Navigate to="/complete-profile" replace />;
    }
  }

  return <Outlet />;
}

function RootRedirect() {
  const { user, profile, loading, profileStatus } = useAuth();

  if (loading) {
    return <LoadingScreen message="Loading Medi Reminder..." />;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (profileStatus === 'missing') {
    return <Navigate to="/complete-profile" replace />;
  }

  if (profile && VALID_ROLES.includes(profile.role)) {
    return <Navigate to={`/${profile.role}`} replace />;
  }

  return <Navigate to="/complete-profile" replace />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<RootRedirect />} />

      <Route element={<PublicOnlyRoute />}>
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
      </Route>

      <Route path="/complete-profile" element={<CompleteProfile />} />

      <Route element={<ProtectedRoute allowedRoles={['patient']} />}>
        <Route
          path="/patient"
          element={
            <DashboardBoundary
              modulePath="../../pages/PatientDashboard.jsx"
              fallbackLabel="Patient Dashboard"
            />
          }
        />
      </Route>

      <Route element={<ProtectedRoute allowedRoles={['pharmacist']} />}>
        <Route
          path="/pharmacist"
          element={
            <DashboardBoundary
              modulePath="../../pages/PharmacistDashboard.jsx"
              fallbackLabel="Pharmacist Dashboard"
            />
          }
        />
      </Route>

      <Route element={<ProtectedRoute allowedRoles={['family']} />}>
        <Route
          path="/family"
          element={
            <DashboardBoundary
              modulePath="../../pages/FamilyDashboard.jsx"
              fallbackLabel="Family Dashboard"
            />
          }
        />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
