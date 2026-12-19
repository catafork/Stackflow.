import { useState } from 'react';
import { LogIn } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { GoogleAuthButton } from '../../components/auth/GoogleAuthButton';
import { PasswordInput } from '../../components/auth/PasswordInput';
import { AlertBanner } from '../../components/common/AlertBanner';
import { usePreferences } from '../../context/PreferencesContext';
import { useAuth } from '../../hooks/useAuth';
import { continueWithGoogle, loginWithEmail } from '../../services/authService';
import { getFriendlyAuthError } from '../../utils/authErrors';
import { getDashboardPathForUser, validateEmail } from '../../utils/validation';

export function LoginPage() {
  const navigate = useNavigate();
  const { hydrateAuthState, setPendingAuthFlow } = useAuth();
  const { t } = usePreferences();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const emailErr = validateEmail(email);
    if (emailErr) {
      setError(emailErr);
      return;
    }
    if (!password) {
      setError('Please enter your password.');
      return;
    }

    setSubmitting(true);
    setPendingAuthFlow(true);
    try {
      const { user, profile } = await loginWithEmail(email, password, rememberMe);
      hydrateAuthState(user, profile);
      navigate(getDashboardPathForUser(user, profile), { replace: true });
    } catch (err) {
      setError(getFriendlyAuthError(err, 'Unable to sign in. Please verify your email and password.'));
    } finally {
      setPendingAuthFlow(false);
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError('');
    setGoogleLoading(true);
    setPendingAuthFlow(true);
    try {
      const { user, profile, isNewUser } = await continueWithGoogle(rememberMe);
      hydrateAuthState(user, profile);
      if (isNewUser) {
        navigate('/complete-profile', { replace: true });
      } else {
        navigate(getDashboardPathForUser(user, profile), { replace: true });
      }
    } catch (err) {
      setError(getFriendlyAuthError(err, 'Google sign-in could not be completed.'));
    } finally {
      setPendingAuthFlow(false);
      setGoogleLoading(false);
    }
  };

  return (
    <div className="page-center">
      <div className="card auth-card">
        <div className="card-header">
          <h1 className="card-title">{t('auth.welcomeBack')}</h1>
          <p className="card-subtitle">{t('auth.loginSubtitle')}</p>
        </div>

        <div className="form-stack">
          {error && <AlertBanner type="danger">{error}</AlertBanner>}

          <GoogleAuthButton
            onClick={handleGoogleSignIn}
            loading={googleLoading}
            disabled={submitting}
            label={t('auth.continueGoogle')}
          />

          <div className="divider">{t('auth.orEmail')}</div>

          <form className="form-stack" onSubmit={handleSubmit} noValidate>
            <div className="form-field">
              <label htmlFor="login-email" className="form-label">
                {t('auth.email')}
              </label>
              <input
                id="login-email"
                type="email"
                className="input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                required
              />
            </div>

            <PasswordInput
              id="login-password"
              label={t('auth.password')}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              autoComplete="current-password"
            />

            <div className="checkbox-row">
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                />
                <span>Keep me signed in</span>
              </label>
              <Link to="/forgot-password" className="text-sm">
                {t('auth.forgotPassword')}
              </Link>
            </div>

            <button
              type="submit"
              className="btn btn-primary btn-full"
              disabled={submitting || googleLoading}
            >
              {submitting ? (
                <>
                  <span className="spinner spinner-sm" style={{ borderTopColor: '#fff' }} />
                  <span>{t('auth.signingIn')}</span>
                </>
              ) : (
                <>
                  <LogIn size={18} />
                  <span>{t('auth.signInBtn')}</span>
                </>
              )}
            </button>
          </form>

          <p className="text-muted text-sm" style={{ textAlign: 'center', margin: '0.5rem 0 0' }}>
            {t('auth.newToApp')} <Link to="/register">{t('auth.createAnAccount')}</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
