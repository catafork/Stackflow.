import { useEffect, useState } from 'react';
import { ShieldCheck, Stethoscope, UserPlus, Users } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { GoogleAuthButton } from '../../components/auth/GoogleAuthButton';
import { PasswordInput } from '../../components/auth/PasswordInput';
import { PasswordStrengthMeter } from '../../components/auth/PasswordStrengthMeter';
import { AlertBanner } from '../../components/common/AlertBanner';
import { usePreferences } from '../../context/PreferencesContext';
import { useAuth } from '../../hooks/useAuth';
import { useDebouncedValue } from '../../hooks/useDebounce';
import { continueWithGoogle, registerWithEmail } from '../../services/authService';
import { getFriendlyAuthError } from '../../utils/authErrors';
import {
  getDashboardPathForUser,
  PROFILE_TAGS,
  validateEmail,
  validateRegistrationForm,
} from '../../utils/validation';

const TAG_ICONS = {
  patient: ShieldCheck,
  family_member: Users,
  pharmacist: Stethoscope,
};

export function RegisterPage() {
  const navigate = useNavigate();
  const { hydrateAuthState, setPendingAuthFlow } = useAuth();
  const { t } = usePreferences();

  const [values, setValues] = useState({
    fullName: '',
    email: '',
    phoneNumber: '',
    password: '',
    confirmPassword: '',
    profileTag: 'patient',
    role: 'patient',
    pharmacyName: '',
    licenseNumber: '',
    specialization: '',
    pharmacyPhone: '',
    pharmacyAddress: '',
    professionalNotes: '',
  });

  const [fieldErrors, setFieldErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  // Debounced inline validation (350ms) for email & password confirmation without interrupting typing
  const debouncedEmail = useDebouncedValue(values.email, 350);
  const debouncedConfirmPassword = useDebouncedValue(values.confirmPassword, 350);

  useEffect(() => {
    if (!debouncedEmail.trim()) return;
    const emailErr = validateEmail(debouncedEmail);
    setFieldErrors((prev) => (prev.email === emailErr ? prev : { ...prev, email: emailErr }));
  }, [debouncedEmail]);

  useEffect(() => {
    if (!debouncedConfirmPassword) return;
    const confirmErr =
      debouncedConfirmPassword === values.password ? '' : 'Passwords do not match.';
    setFieldErrors((prev) =>
      prev.confirmPassword === confirmErr ? prev : { ...prev, confirmPassword: confirmErr }
    );
  }, [debouncedConfirmPassword, values.password]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setValues((prev) => ({ ...prev, [name]: value }));
    if (fieldErrors[name]) {
      setFieldErrors((prev) => ({ ...prev, [name]: '' }));
    }
  };

  const handleTagSelect = (tag) => {
    setValues((prev) => ({ ...prev, profileTag: tag, role: tag }));
    setFieldErrors((prev) => ({ ...prev, role: '' }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setServerError('');

    const errors = validateRegistrationForm(values, { requirePassword: true });
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setSubmitting(true);
    setPendingAuthFlow(true);
    try {
      const { user, profile } = await registerWithEmail(values);
      hydrateAuthState(user, profile);
      navigate('/verify-email', { replace: true });
    } catch (err) {
      setServerError(getFriendlyAuthError(err, 'Registration failed. Please review your details.'));
    } finally {
      setPendingAuthFlow(false);
      setSubmitting(false);
    }
  };

  const handleGoogleSignUp = async () => {
    setServerError('');
    setGoogleLoading(true);
    setPendingAuthFlow(true);
    try {
      const { user, profile, isNewUser } = await continueWithGoogle(true);
      hydrateAuthState(user, profile);
      if (isNewUser) {
        navigate('/complete-profile', { replace: true });
      } else {
        navigate(getDashboardPathForUser(user, profile), { replace: true });
      }
    } catch (err) {
      setServerError(getFriendlyAuthError(err, 'Unable to continue with Google.'));
    } finally {
      setPendingAuthFlow(false);
      setGoogleLoading(false);
    }
  };

  return (
    <div className="page-center">
      <div className="card auth-card-wide">
        <div className="card-header">
          <h1 className="card-title">{t('auth.createTitle')}</h1>
          <p className="card-subtitle">{t('auth.createSubtitle')}</p>
        </div>

        <div className="form-stack">
          {serverError && <AlertBanner type="danger">{serverError}</AlertBanner>}

          <GoogleAuthButton
            onClick={handleGoogleSignUp}
            loading={googleLoading}
            disabled={submitting}
            label="Continue with Google"
          />

          <div className="divider">or register with email</div>

          <form className="form-stack" onSubmit={handleSubmit} noValidate>
            <div className="form-field">
              <span className="form-label">Choose Profile Tag (Editable Anytime)</span>
              <span className="field-hint" style={{ marginBottom: '0.35rem' }}>
                Tags are profile labels only — they never restrict features or automatically grant
                access to anyone&apos;s data.
              </span>
              <div className="role-grid" role="radiogroup" aria-label="Profile Tag">
                {PROFILE_TAGS.map((item) => {
                  const Icon = TAG_ICONS[item.value];
                  const selected = values.profileTag === item.value;
                  return (
                    <button
                      key={item.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      className={`role-option ${selected ? 'selected' : ''}`}
                      onClick={() => handleTagSelect(item.value)}
                    >
                      <Icon size={20} aria-hidden="true" />
                      <span className="role-option-title">{item.label}</span>
                      <span className="role-option-desc">{item.description}</span>
                    </button>
                  );
                })}
              </div>
              {fieldErrors.role && <span className="field-error">{fieldErrors.role}</span>}
            </div>

            <div className="form-grid-2">
              <div className="form-field">
                <label htmlFor="fullName" className="form-label">
                  Full Name
                </label>
                <input
                  id="fullName"
                  name="fullName"
                  type="text"
                  className={`input ${fieldErrors.fullName ? 'input-error' : ''}`}
                  value={values.fullName}
                  onChange={handleChange}
                  placeholder="e.g., Sarah Johnson"
                  autoComplete="name"
                  required
                />
                {fieldErrors.fullName && <span className="field-error">{fieldErrors.fullName}</span>}
              </div>

              <div className="form-field">
                <label htmlFor="phoneNumber" className="form-label">
                  Phone Number
                </label>
                <input
                  id="phoneNumber"
                  name="phoneNumber"
                  type="tel"
                  className={`input ${fieldErrors.phoneNumber ? 'input-error' : ''}`}
                  value={values.phoneNumber}
                  onChange={handleChange}
                  placeholder="+1 555 234 5678"
                  autoComplete="tel"
                  required
                />
                {fieldErrors.phoneNumber && (
                  <span className="field-error">{fieldErrors.phoneNumber}</span>
                )}
              </div>
            </div>

            <div className="form-field">
              <label htmlFor="email" className="form-label">
                Email Address
              </label>
              <input
                id="email"
                name="email"
                type="email"
                className={`input ${fieldErrors.email ? 'input-error' : ''}`}
                value={values.email}
                onChange={handleChange}
                placeholder="you@example.com"
                autoComplete="email"
                required
              />
              {fieldErrors.email && <span className="field-error">{fieldErrors.email}</span>}
            </div>

            <div className="form-grid-2">
              <PasswordInput
                id="password"
                name="password"
                label="Password"
                value={values.password}
                onChange={handleChange}
                placeholder="Create a strong password"
                autoComplete="new-password"
                error={fieldErrors.password}
              />

              <PasswordInput
                id="confirmPassword"
                name="confirmPassword"
                label="Confirm Password"
                value={values.confirmPassword}
                onChange={handleChange}
                placeholder="Repeat your password"
                autoComplete="new-password"
                error={fieldErrors.confirmPassword}
              />
            </div>

            <PasswordStrengthMeter password={values.password} />

            {values.profileTag === 'pharmacist' && (
              <div className="section-subcard form-stack">
                <div className="form-label">Optional Pharmacy Information</div>
                <div className="form-grid-2">
                  <div className="form-field">
                    <label htmlFor="pharmacyName" className="form-label">
                      Pharmacy Name (Optional)
                    </label>
                    <input
                      id="pharmacyName"
                      name="pharmacyName"
                      type="text"
                      className="input"
                      value={values.pharmacyName}
                      onChange={handleChange}
                      placeholder="CarePlus Pharmacy"
                    />
                  </div>

                  <div className="form-field">
                    <label htmlFor="specialization" className="form-label">
                      Specialization (Optional)
                    </label>
                    <input
                      id="specialization"
                      name="specialization"
                      type="text"
                      className="input"
                      value={values.specialization}
                      onChange={handleChange}
                      placeholder="Geriatric & Chronic Care"
                    />
                  </div>
                </div>
              </div>
            )}

            <button
              type="submit"
              className="btn btn-primary btn-full"
              disabled={submitting || googleLoading}
            >
              {submitting ? (
                <>
                  <span className="spinner spinner-sm" style={{ borderTopColor: '#fff' }} />
                  <span>Creating account...</span>
                </>
              ) : (
                <>
                  <UserPlus size={18} />
                  <span>Create Account</span>
                </>
              )}
            </button>
          </form>

          <p className="text-muted text-sm" style={{ textAlign: 'center', margin: '0.25rem 0 0' }}>
            Already have an account? <Link to="/login">Sign in</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
