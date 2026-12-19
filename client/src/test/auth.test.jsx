import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { PasswordInput } from '../components/auth/PasswordInput';
import { PasswordStrengthMeter } from '../components/auth/PasswordStrengthMeter';
import { ProtectedRoute } from '../components/protected/ProtectedRoute';
import { AuthContext } from '../context/AuthContext';
import { AuthActionPage } from '../pages/auth/AuthActionPage';
import { ForgotPasswordPage } from '../pages/auth/ForgotPasswordPage';
import { LoginPage } from '../pages/auth/LoginPage';
import { RegisterPage } from '../pages/auth/RegisterPage';
import { getFriendlyAuthError } from '../utils/authErrors';
import {
  calculateProfileCompleteness,
  evaluatePasswordStrength,
  getDashboardPathForUser,
  validateRegistrationForm,
} from '../utils/validation';

function renderWithAuth(authValue, initialEntry = '/dashboard') {
  return render(
    <AuthContext.Provider value={authValue}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/login" element={<div>Login Screen</div>} />
          <Route path="/complete-profile" element={<div>Complete Profile Screen</div>} />
          <Route path="/verify-email" element={<div>Verify Email Screen</div>} />
          <Route path="/account-restricted" element={<div>Account Restricted Screen</div>} />
          <Route path="/unauthorized" element={<div>Unauthorized Screen</div>} />
          <Route
            path="/dashboard"
            element={
              <ProtectedRoute>
                <div>Unified Dashboard Content</div>
              </ProtectedRoute>
            }
          />
          <Route
            path="/dashboard/admin"
            element={
              <ProtectedRoute requireAdmin>
                <div>Admin Console Content</div>
              </ProtectedRoute>
            }
          />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>
  );
}

describe('Validation & Equal-Permission Redirection Logic', () => {
  it('validates registration fields without blocking pharmacist profile tags behind mandatory license approval', () => {
    const invalidErrors = validateRegistrationForm({
      fullName: 'A',
      email: 'bad-email',
      phoneNumber: '123',
      password: 'weak',
      confirmPassword: 'different',
      profileTag: 'patient',
    });

    expect(invalidErrors.fullName).toBeTruthy();
    expect(invalidErrors.email).toBeTruthy();
    expect(invalidErrors.phoneNumber).toBeTruthy();
    expect(invalidErrors.password).toBeTruthy();
    expect(invalidErrors.confirmPassword).toBeTruthy();

    // Pharmacist is an editable profile tag only — optional pharmacy info should NOT block signup
    const pharmacistErrors = validateRegistrationForm({
      fullName: 'Dr. Nina Patel',
      email: 'nina@pharmacy.org',
      phoneNumber: '+1 555 019 2834',
      password: 'StrongPassword1!',
      confirmPassword: 'StrongPassword1!',
      profileTag: 'pharmacist',
      pharmacyName: '',
      licenseNumber: '',
    });

    expect(Object.keys(pharmacistErrors)).toHaveLength(0);
  });

  it('evaluates password strength accurately', () => {
    expect(evaluatePasswordStrength('abc').isStrongEnough).toBe(false);
    expect(evaluatePasswordStrength('MediAlarm2026!').label).toBe('Strong');
  });

  it('routes all verified active users equally to /dashboard regardless of profile tag', () => {
    expect(getDashboardPathForUser(null, null)).toBe('/login');
    expect(getDashboardPathForUser({ uid: '1', emailVerified: true }, null)).toBe('/complete-profile');
    expect(
      getDashboardPathForUser(
        { uid: '1', emailVerified: false },
        { profileTag: 'patient', accountStatus: 'active' }
      )
    ).toBe('/verify-email');
    expect(
      getDashboardPathForUser(
        { uid: '1', emailVerified: true },
        { profileTag: 'patient', accountStatus: 'suspended' }
      )
    ).toBe('/account-restricted');

    // Equal access for all 3 editable profile tags
    expect(
      getDashboardPathForUser(
        { uid: '1', emailVerified: true },
        { profileTag: 'patient', role: 'patient', accountStatus: 'active' }
      )
    ).toBe('/dashboard');
    expect(
      getDashboardPathForUser(
        { uid: '2', emailVerified: true },
        { profileTag: 'family_member', role: 'family_member', accountStatus: 'active' }
      )
    ).toBe('/dashboard');
    expect(
      getDashboardPathForUser(
        { uid: '3', emailVerified: true },
        { profileTag: 'pharmacist', role: 'pharmacist', accountStatus: 'active' }
      )
    ).toBe('/dashboard');
  });

  it('calculates profile completeness equally across tags', () => {
    const res = calculateProfileCompleteness({
      profileTag: 'patient',
      fullName: 'John Doe',
      phoneNumber: '+15551234567',
      emailVerified: true,
      profileImage: '',
      dateOfBirth: '',
      emergencyContact: '',
      address: '',
    });
    expect(res.percent).toBe(43);
    expect(res.missing).toContain('Emergency Contact');
  });
});

describe('Auth UI Components & Equal-Access ProtectedRoute', () => {
  it('toggles password visibility in PasswordInput', () => {
    render(
      <PasswordInput
        id="pw"
        label="Password"
        value="Secret123!"
        onChange={() => {}}
      />
    );
    const input = screen.getByLabelText('Password');
    expect(input).toHaveAttribute('type', 'password');

    fireEvent.click(screen.getByRole('button', { name: 'Show Password' }));
    expect(input).toHaveAttribute('type', 'text');
  });

  it('renders live PasswordStrengthMeter checklist', () => {
    render(<PasswordStrengthMeter password="MediAlarm1!" />);
    expect(screen.getByText('Strong')).toBeInTheDocument();
  });

  it('blocks unverified and suspended users from protected routes', () => {
    const { unmount } = renderWithAuth({
      firebaseUser: { uid: 'u1', emailVerified: false },
      userProfile: { profileTag: 'patient', accountStatus: 'active' },
      loading: false,
    });
    expect(screen.getByText('Verify Email Screen')).toBeInTheDocument();
    unmount();

    renderWithAuth({
      firebaseUser: { uid: 'u2', emailVerified: true },
      userProfile: { profileTag: 'pharmacist', accountStatus: 'suspended' },
      loading: false,
    });
    expect(screen.getByText('Account Restricted Screen')).toBeInTheDocument();
  });

  it('grants equal dashboard access to Patient, Family Member, and Pharmacist tags', () => {
    for (const tag of ['patient', 'family_member', 'pharmacist']) {
      const { unmount } = renderWithAuth(
        {
          firebaseUser: { uid: `u-${tag}`, emailVerified: true },
          userProfile: { profileTag: tag, role: tag, accountStatus: 'active' },
          loading: false,
        },
        '/dashboard'
      );
      expect(screen.getByText('Unified Dashboard Content')).toBeInTheDocument();
      unmount();
    }
  });

  it('still blocks non-admin users from requireAdmin routes', () => {
    renderWithAuth(
      {
        firebaseUser: { uid: 'u3', emailVerified: true },
        userProfile: { profileTag: 'pharmacist', role: 'pharmacist', accountStatus: 'active' },
        loading: false,
      },
      '/dashboard/admin'
    );
    expect(screen.getByText('Unauthorized Screen')).toBeInTheDocument();
  });

  it('renders LoginPage with Continue with Google and Forgot Password link', () => {
    render(
      <AuthContext.Provider value={{ hydrateAuthState: () => {}, setPendingAuthFlow: () => {} }}>
        <MemoryRouter>
          <LoginPage />
        </MemoryRouter>
      </AuthContext.Provider>
    );
    expect(screen.getByRole('button', { name: /continue with google/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/email address/i)).toBeInTheDocument();
    expect(screen.getByText(/forgot password\?/i)).toBeInTheDocument();
  });

  it('shows editable profile tag picker and optional pharmacy fields on RegisterPage', () => {
    render(
      <AuthContext.Provider value={{ hydrateAuthState: () => {}, setPendingAuthFlow: () => {} }}>
        <MemoryRouter>
          <RegisterPage />
        </MemoryRouter>
      </AuthContext.Provider>
    );
    expect(screen.getByText(/choose profile tag/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/pharmacy name/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: /pharmacist/i }));
    expect(screen.getByLabelText(/pharmacy name \(optional\)/i)).toBeInTheDocument();
  });

  it('maps auth/operation-not-allowed to actionable Firebase setup message and validates ForgotPasswordPage', () => {
    expect(getFriendlyAuthError({ code: 'auth/operation-not-allowed' })).toMatch(
      /Authentication → Sign-in method/i
    );

    render(
      <MemoryRouter>
        <ForgotPasswordPage />
      </MemoryRouter>
    );
    fireEvent.click(screen.getByRole('button', { name: /send password reset email/i }));
    expect(screen.getByText(/email address is required/i)).toBeInTheDocument();
  });

  it('handles missing/invalid action code cleanly on AuthActionPage', () => {
    render(
      <MemoryRouter initialEntries={['/auth/action']}>
        <Routes>
          <Route path="/auth/action" element={<AuthActionPage />} />
        </Routes>
      </MemoryRouter>
    );
    expect(screen.getByText(/link expired or already used/i)).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /request a new password reset link/i })
    ).toBeInTheDocument();
  });

  it('shows Firestore recovery card instead of redirecting when profile load fails', () => {
    renderWithAuth(
      {
        firebaseUser: { uid: 'u5', emailVerified: true },
        userProfile: null,
        authError: 'Timed out loading your profile from Cloud Firestore.',
        refreshProfile: async () => {},
        loading: false,
      },
      '/dashboard'
    );
    expect(screen.getByText(/could not reach cloud firestore/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /retry connection/i })).toBeInTheDocument();
  });
});
