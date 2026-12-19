import { useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, MailCheck } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { PasswordInput } from '../../components/auth/PasswordInput';
import { PasswordStrengthMeter } from '../../components/auth/PasswordStrengthMeter';
import { AlertBanner } from '../../components/common/AlertBanner';
import {
  applyEmailVerificationCode,
  confirmPasswordResetWithCode,
  verifyResetCode,
} from '../../services/authService';
import { getFriendlyAuthError } from '../../utils/authErrors';
import { validatePassword } from '../../utils/validation';

export function AuthActionPage() {
  const [searchParams] = useSearchParams();
  const mode = searchParams.get('mode') || '';
  const oobCode = searchParams.get('oobCode') || '';

  const [status, setStatus] = useState('verifying'); // verifying | ready | done | error
  const [accountEmail, setAccountEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;

    async function processAction() {
      if (!oobCode || !mode) {
        setStatus('error');
        setError('This authentication link is incomplete or invalid.');
        return;
      }

      if (mode === 'resetPassword') {
        try {
          const email = await verifyResetCode(oobCode);
          if (!active) return;
          setAccountEmail(email);
          setStatus('ready');
        } catch (err) {
          if (!active) return;
          setStatus('error');
          setError(
            getFriendlyAuthError(
              err,
              'Your password reset link has expired or has already been used.'
            )
          );
        }
        return;
      }

      if (mode === 'verifyEmail') {
        try {
          await applyEmailVerificationCode(oobCode);
          if (!active) return;
          setStatus('done');
        } catch (err) {
          if (!active) return;
          setStatus('error');
          setError(
            getFriendlyAuthError(
              err,
              'Your email verification link has expired or has already been used.'
            )
          );
        }
        return;
      }

      setStatus('error');
      setError('Unsupported authentication action link.');
    }

    processAction();
    return () => {
      active = false;
    };
  }, [mode, oobCode]);

  const handleResetSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const passErr = validatePassword(newPassword);
    if (passErr) {
      setError(passErr);
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      await confirmPasswordResetWithCode(oobCode, newPassword);
      setStatus('done');
    } catch (err) {
      setError(getFriendlyAuthError(err, 'Could not reset your password. Please request a new link.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="page-center">
      <div className="card auth-card">
        {status === 'verifying' && (
          <div style={{ textAlign: 'center', padding: '1rem 0' }}>
            <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '1rem' }}>
              <div className="spinner" style={{ width: 34, height: 34 }} />
            </div>
            <h1 className="card-title">Verifying your link...</h1>
            <p className="card-subtitle">Please wait while Medi Reminder checks your secure link.</p>
          </div>
        )}

        {status === 'error' && (
          <div className="form-stack">
            <h1 className="card-title">Link Expired or Already Used</h1>
            <AlertBanner type="danger">{error}</AlertBanner>
            <p className="text-muted text-sm" style={{ margin: 0 }}>
              Tip: Requesting a new password reset email automatically invalidates previous links.
              Request one fresh link and click only the newest email at the bottom of your inbox
              thread.
            </p>
            <Link to="/forgot-password" className="btn btn-primary btn-full">
              Request a New Password Reset Link
            </Link>
            <Link to="/login" className="btn btn-secondary btn-full">
              Back to Sign In
            </Link>
          </div>
        )}

        {status === 'ready' && mode === 'resetPassword' && (
          <div className="form-stack">
            <div className="card-header" style={{ marginBottom: 0 }}>
              <h1 className="card-title">Choose a new password</h1>
              <p className="card-subtitle">
                Resetting password for <strong>{accountEmail}</strong>
              </p>
            </div>

            {error && <AlertBanner type="danger">{error}</AlertBanner>}

            <form className="form-stack" onSubmit={handleResetSubmit} noValidate>
              <PasswordInput
                id="action-new-password"
                label="New Password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Create a strong password"
                autoComplete="new-password"
              />
              <PasswordStrengthMeter password={newPassword} />
              <PasswordInput
                id="action-confirm-password"
                label="Confirm New Password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repeat new password"
                autoComplete="new-password"
              />
              <button type="submit" className="btn btn-primary btn-full" disabled={submitting}>
                <KeyRound size={18} />
                <span>{submitting ? 'Updating password...' : 'Save New Password'}</span>
              </button>
            </form>
          </div>
        )}

        {status === 'done' && (
          <div className="form-stack" style={{ textAlign: 'center' }}>
            <div
              style={{
                display: 'inline-flex',
                margin: '0 auto',
                padding: '0.85rem',
                borderRadius: '50%',
                background: 'var(--success-bg)',
                color: 'var(--success)',
              }}
            >
              {mode === 'verifyEmail' ? <MailCheck size={34} /> : <CheckCircle2 size={34} />}
            </div>
            <h1 className="card-title">
              {mode === 'verifyEmail' ? 'Email Verified!' : 'Password Updated!'}
            </h1>
            <p className="card-subtitle">
              {mode === 'verifyEmail'
                ? 'Your Medi Reminder email address is verified. You can now sign in to your dashboard.'
                : 'Your password has been reset successfully. You can now sign in with your new password.'}
            </p>
            <Link to="/login" className="btn btn-primary btn-full">
              Continue to Sign In
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
