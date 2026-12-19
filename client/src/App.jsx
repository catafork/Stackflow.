import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { CallOverlay } from './components/calls/CallOverlay';
import { AlertBanner } from './components/common/AlertBanner';
import { Navbar } from './components/common/Navbar';
import {
  GuestOnlyRoute,
  PharmacistWebRoute,
  ProtectedRoute,
} from './components/protected/ProtectedRoute';
import { MedicineAlarmOverlay } from './components/reminders/MedicineAlarmOverlay';
import { AuthProvider } from './context/AuthContext';
import { CallProvider } from './context/CallContext';
import { PreferencesProvider } from './context/PreferencesContext';
import { RealtimeDataProvider } from './context/RealtimeDataContext';
import { isFirebaseConfigured, missingConfigKeys } from './firebase/firebaseConfig';
import { HomeRedirect } from './pages/HomeRedirect';
import { AccountRestrictedPage } from './pages/auth/AccountRestrictedPage';
import { AuthActionPage } from './pages/auth/AuthActionPage';
import { CompleteProfilePage } from './pages/auth/CompleteProfilePage';
import { ForgotPasswordPage } from './pages/auth/ForgotPasswordPage';
import { LoginPage } from './pages/auth/LoginPage';
import { RegisterPage } from './pages/auth/RegisterPage';
import { UnauthorizedPage } from './pages/auth/UnauthorizedPage';
import { VerifyEmailPage } from './pages/auth/VerifyEmailPage';
import { ConnectedWorkspacePage } from './pages/connections/ConnectedWorkspacePage';
import { ConnectionsPage } from './pages/connections/ConnectionsPage';
import { AdminDashboard } from './pages/dashboard/AdminDashboard';
import { UnifiedDashboard } from './pages/dashboard/UnifiedDashboard';
import { EmergencyPage } from './pages/emergency/EmergencyPage';
import { MedicalReportsPage } from './pages/medicalReports/MedicalReportsPage';
import { AddMedicinePage } from './pages/medicines/AddMedicine';
import { MedicineDetailsPage } from './pages/medicines/MedicineDetails';
import { MedicineHistoryPage } from './pages/medicines/MedicineHistory';
import { MedicinesHubPage } from './pages/medicines/MedicinesHubPage';
import { MessagesPage } from './pages/messages/MessagesPage';
import { NotificationsPage } from './pages/notifications/NotificationsPage';
import { PharmacistDashboardPage } from './pages/pharmacist/PharmacistDashboardPage';
import { ProfilePage } from './pages/profile/ProfilePage';
import { RefillsPage } from './pages/refills/RefillsPage';
import { RemindersPage } from './pages/reminders/RemindersPage';
import { ReportsPage } from './pages/reports/ReportsPage';
import { SettingsPage } from './pages/settings/SettingsPage';

function FirebaseSetupNotice() {
  return (
    <div className="page-center">
      <div className="card auth-card-wide">
        <h1 className="card-title">Firebase Environment Setup Required</h1>
        <AlertBanner type="warning">
          Missing environment variables in <code>client/.env</code>:{' '}
          <strong>{missingConfigKeys.join(', ')}</strong>. Copy <code>client/.env.example</code> to{' '}
          <code>client/.env</code> and restart the Vite server.
        </AlertBanner>
      </div>
    </div>
  );
}

export function AppRoutes() {
  return (
    <div className="app-shell">
      <Navbar />
      <MedicineAlarmOverlay />
      <CallOverlay />
      <main style={{ flex: 1 }}>
        <Routes>
          <Route path="/" element={<HomeRedirect />} />

          <Route
            path="/login"
            element={
              <GuestOnlyRoute>
                <LoginPage />
              </GuestOnlyRoute>
            }
          />
          <Route
            path="/register"
            element={
              <GuestOnlyRoute>
                <RegisterPage />
              </GuestOnlyRoute>
            }
          />
          <Route
            path="/forgot-password"
            element={
              <GuestOnlyRoute>
                <ForgotPasswordPage />
              </GuestOnlyRoute>
            }
          />

          <Route path="/auth/action" element={<AuthActionPage />} />
          <Route path="/complete-profile" element={<CompleteProfilePage />} />

          <Route
            path="/verify-email"
            element={
              <ProtectedRoute requireVerified={false}>
                <VerifyEmailPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/account-restricted"
            element={
              <ProtectedRoute requireVerified={false} allowRestricted>
                <AccountRestrictedPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/unauthorized"
            element={
              <ProtectedRoute requireVerified={false}>
                <UnauthorizedPage />
              </ProtectedRoute>
            }
          />

          {/* Equal Unified Workspace Routes — Available to ALL verified users regardless of profile tag */}
          <Route
            path="/dashboard"
            element={
              <ProtectedRoute>
                <UnifiedDashboard />
              </ProtectedRoute>
            }
          />

          <Route
            path="/reminders"
            element={
              <ProtectedRoute>
                <RemindersPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/connections"
            element={
              <ProtectedRoute>
                <ConnectionsPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/connected/:ownerId"
            element={
              <ProtectedRoute>
                <ConnectedWorkspacePage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/medicines"
            element={
              <ProtectedRoute>
                <MedicinesHubPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/medicines/new"
            element={
              <ProtectedRoute>
                <AddMedicinePage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/medicines/:medicineId"
            element={
              <ProtectedRoute>
                <MedicineDetailsPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/history"
            element={
              <ProtectedRoute>
                <MedicineHistoryPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/refills"
            element={
              <ProtectedRoute>
                <RefillsPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/reports"
            element={
              <ProtectedRoute>
                <ReportsPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/medical-reports"
            element={
              <ProtectedRoute>
                <MedicalReportsPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/messages"
            element={
              <ProtectedRoute>
                <MessagesPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/notifications"
            element={
              <ProtectedRoute>
                <NotificationsPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/profile"
            element={
              <ProtectedRoute>
                <ProfilePage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/settings"
            element={
              <ProtectedRoute>
                <SettingsPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/emergency"
            element={
              <ProtectedRoute>
                <EmergencyPage />
              </ProtectedRoute>
            }
          />

          {/* Web-Only Pharmacist Dashboard (disabled in Android APK builds) */}
          <Route
            path="/pharmacist"
            element={
              <ProtectedRoute>
                <PharmacistWebRoute>
                  <PharmacistDashboardPage />
                </PharmacistWebRoute>
              </ProtectedRoute>
            }
          />

          {/* Admin Console */}
          <Route
            path="/dashboard/admin"
            element={
              <ProtectedRoute requireAdmin>
                <AdminDashboard />
              </ProtectedRoute>
            }
          />

          {/* Seamless legacy URL redirects so old links/bookmarks keep working */}
          <Route path="/dashboard/patient" element={<Navigate to="/dashboard" replace />} />
          <Route path="/dashboard/family" element={<Navigate to="/dashboard" replace />} />
          <Route path="/dashboard/pharmacist" element={<Navigate to="/dashboard" replace />} />
          <Route path="/pending-approval" element={<Navigate to="/dashboard" replace />} />
          <Route path="/pharmacist/patients" element={<Navigate to="/connections" replace />} />
          <Route path="/pharmacist/medicines" element={<Navigate to="/medicines" replace />} />
          <Route path="/pharmacist/medicines/new" element={<Navigate to="/medicines/new" replace />} />
          <Route path="/pharmacist/medicines/history" element={<Navigate to="/history" replace />} />
          <Route
            path="/pharmacist/medicines/:medicineId"
            element={
              <ProtectedRoute>
                <MedicineDetailsPage />
              </ProtectedRoute>
            }
          />
          <Route path="/patient/profile" element={<Navigate to="/profile" replace />} />
          <Route path="/patient/medicines" element={<Navigate to="/medicines" replace />} />
          <Route
            path="/patient/medicines/:medicineId"
            element={
              <ProtectedRoute>
                <MedicineDetailsPage />
              </ProtectedRoute>
            }
          />
          <Route path="/family/patients" element={<Navigate to="/connections" replace />} />
          <Route path="/family/patients/:ownerId" element={<Navigate to="/connections" replace />} />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}

export default function App() {
  if (!isFirebaseConfigured) {
    return <FirebaseSetupNotice />;
  }

  return (
    <BrowserRouter>
      <AuthProvider>
        <PreferencesProvider>
          <RealtimeDataProvider>
            <CallProvider>
              <AppRoutes />
            </CallProvider>
          </RealtimeDataProvider>
        </PreferencesProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
