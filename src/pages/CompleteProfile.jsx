import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import {
  AlertCircle,
  Loader2,
  LogOut,
  RefreshCw,
  User,
  UserRound,
  Users,
} from 'lucide-react';
import AuthLayout from '../components/common/AuthLayout';
import LoadingScreen from '../components/common/LoadingScreen';
import { useAuth } from '../context/AuthContext';
import { completeUserProfile } from '../services/authService';

const ROLE_OPTIONS = [
  {
    value: 'patient',
    title: 'Patient',
    description: 'Manage your medicine reminders.',
    Icon: UserRound,
  },
  {
    value: 'family',
    title: 'Family Member',
    description: 'Support and monitor your loved ones.',
    Icon: Users,
  },
];

export default function CompleteProfile() {
  const { user, profile, loading, error: authError, profileStatus, logout } = useAuth();
  const [name, setName] = useState(user?.displayName || '');
  const [role, setRole] = useState('patient');
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (loading) {
    return <LoadingScreen message="Checking your account profile..." />;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (profile) {
    return <Navigate to={`/${profile.role}`} replace />;
  }

  if (profileStatus === 'error') {
    return (
      <AuthLayout>
        <div className="auth-header">
          <h2 className="auth-title">Profile Unavailable</h2>
          <p className="auth-subtitle">
            We could not verify your account profile right now.
          </p>
        </div>

        <div className="auth-alert auth-alert-error" role="alert">
          <AlertCircle size={18} aria-hidden="true" />
          <span>{authError || 'Unable to access Firestore profile.'}</span>
        </div>

        <div className="auth-recovery-actions">
          <button
            type="button"
            className="auth-submit-btn"
            onClick={() => window.location.reload()}
          >
            <RefreshCw size={18} aria-hidden="true" />
            <span>Retry</span>
          </button>
          <button
            type="button"
            className="auth-secondary-btn"
            onClick={logout}
          >
            <LogOut size={18} aria-hidden="true" />
            <span>Sign Out</span>
          </button>
        </div>
      </AuthLayout>
    );
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (submitting) return;

    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      setFormError('Please enter your full name (at least 2 characters).');
      return;
    }

    setFormError('');
    setSubmitting(true);

    try {
      await completeUserProfile(trimmedName, role);
    } catch (err) {
      setFormError(err.message || 'Unable to save your profile. Please try again.');
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout>
      <div className="auth-header">
        <h2 className="auth-title">Complete your profile</h2>
        <p className="auth-subtitle">
          Finish setting up your Medi Reminder profile for {user.email}.
        </p>
      </div>

      {formError && (
        <div className="auth-alert auth-alert-error" role="alert">
          <AlertCircle size={18} aria-hidden="true" />
          <span>{formError}</span>
        </div>
      )}

      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        <div className="auth-field">
          <label htmlFor="complete-name" className="auth-label">
            Full name
          </label>
          <div className="auth-input-wrap">
            <User size={18} className="auth-input-icon" aria-hidden="true" />
            <input
              id="complete-name"
              type="text"
              className="auth-input"
              placeholder="e.g. Ayesha Khan"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="name"
              required
              disabled={submitting}
            />
          </div>
        </div>

        <fieldset className="auth-role-fieldset">
          <legend className="auth-label">Select your role</legend>
          <div className="auth-role-grid">
            {ROLE_OPTIONS.map((option) => {
              const IconComponent = option.Icon;
              const isSelected = role === option.value;
              return (
                <label
                  key={option.value}
                  className={`auth-role-card ${isSelected ? 'auth-role-card-selected' : ''}`}
                >
                  <input
                    type="radio"
                    name="complete-role"
                    value={option.value}
                    checked={isSelected}
                    onChange={() => setRole(option.value)}
                    className="auth-role-radio"
                    disabled={submitting}
                  />
                  <span className="auth-role-icon" aria-hidden="true">
                    <IconComponent size={20} />
                  </span>
                  <span className="auth-role-content">
                    <span className="auth-role-title">{option.title}</span>
                    <span className="auth-role-desc">{option.description}</span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <div className="auth-recovery-actions">
          <button type="submit" className="auth-submit-btn" disabled={submitting}>
            {submitting ? (
              <>
                <Loader2 size={18} className="shared-spin" aria-hidden="true" />
                <span>Saving profile...</span>
              </>
            ) : (
              <span>Complete Profile</span>
            )}
          </button>

          <button
            type="button"
            className="auth-secondary-btn"
            onClick={logout}
            disabled={submitting}
          >
            <LogOut size={18} aria-hidden="true" />
            <span>Sign Out</span>
          </button>
        </div>
      </form>
    </AuthLayout>
  );
}
