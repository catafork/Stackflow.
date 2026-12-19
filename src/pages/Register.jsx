import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  Eye,
  EyeOff,
  Info,
  Loader2,
  Lock,
  Mail,
  User,
  UserRound,
  Users,
} from 'lucide-react';
import AuthLayout from '../components/common/AuthLayout';
import { registerUser } from '../services/authService';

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

export default function Register() {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [role, setRole] = useState('patient');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    if (submitting) return;

    const trimmedName = name.trim();
    const trimmedEmail = email.trim();

    if (trimmedName.length < 2) {
      setError('Please enter your full name (at least 2 characters).');
      return;
    }
    if (!trimmedEmail) {
      setError('Please enter your email address.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match. Please check and try again.');
      return;
    }

    setError('');
    setSubmitting(true);

    try {
      await registerUser(trimmedName, trimmedEmail, password, role);
    } catch (err) {
      if (err?.code === 'profile-creation-failed') {
        navigate('/complete-profile', { replace: true });
        return;
      }
      setError(err.message || 'Unable to create account. Please try again.');
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout>
      <div className="auth-header">
        <h2 className="auth-title">Create your account</h2>
        <p className="auth-subtitle">
          Join Medi Reminder as a patient or family member.
        </p>
      </div>

      {error && (
        <div className="auth-alert auth-alert-error" role="alert">
          <AlertCircle size={18} aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        <div className="auth-field">
          <label htmlFor="register-name" className="auth-label">
            Full name
          </label>
          <div className="auth-input-wrap">
            <User size={18} className="auth-input-icon" aria-hidden="true" />
            <input
              id="register-name"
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

        <div className="auth-field">
          <label htmlFor="register-email" className="auth-label">
            Email address
          </label>
          <div className="auth-input-wrap">
            <Mail size={18} className="auth-input-icon" aria-hidden="true" />
            <input
              id="register-email"
              type="email"
              className="auth-input"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              required
              disabled={submitting}
            />
          </div>
        </div>

        <div className="auth-field">
          <label htmlFor="register-password" className="auth-label">
            Password
          </label>
          <div className="auth-input-wrap">
            <Lock size={18} className="auth-input-icon" aria-hidden="true" />
            <input
              id="register-password"
              type={showPassword ? 'text' : 'password'}
              className="auth-input auth-input-password"
              placeholder="Minimum 8 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
              required
              disabled={submitting}
            />
            <button
              type="button"
              className="auth-visibility-btn"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              disabled={submitting}
            >
              {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
        </div>

        <div className="auth-field">
          <label htmlFor="register-confirm-password" className="auth-label">
            Confirm password
          </label>
          <div className="auth-input-wrap">
            <Lock size={18} className="auth-input-icon" aria-hidden="true" />
            <input
              id="register-confirm-password"
              type={showConfirmPassword ? 'text' : 'password'}
              className="auth-input auth-input-password"
              placeholder="Re-enter your password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              autoComplete="new-password"
              required
              disabled={submitting}
            />
            <button
              type="button"
              className="auth-visibility-btn"
              onClick={() => setShowConfirmPassword((prev) => !prev)}
              aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
              disabled={submitting}
            >
              {showConfirmPassword ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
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
                    name="role"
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

        <div className="auth-info-note">
          <Info size={16} aria-hidden="true" />
          <span>Pharmacist accounts require administrator approval.</span>
        </div>

        <button type="submit" className="auth-submit-btn" disabled={submitting}>
          {submitting ? (
            <>
              <Loader2 size={18} className="shared-spin" aria-hidden="true" />
              <span>Creating account...</span>
            </>
          ) : (
            <span>Register</span>
          )}
        </button>
      </form>

      <p className="auth-footer-text">
        Already have an account?{' '}
        <Link to="/login" className="auth-link">
          Sign in
        </Link>
      </p>
    </AuthLayout>
  );
}
