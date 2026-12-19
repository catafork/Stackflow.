import { useEffect, useState } from 'react';
import { LogOut, MailCheck, RefreshCw, Send } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { AlertBanner } from '../../components/common/AlertBanner';
import { useAuth } from '../../hooks/useAuth';
import {
  logoutUser,
  refreshVerificationStatus,
  resendVerificationEmail,
} from '../../services/authService';
import { getFriendlyAuthError } from '../../utils/authErrors';
import { getDashboardPathForUser } from '../../utils/validation';

export function VerifyEmailPage() {
  const { firebaseUser, userProfile, refreshProfile } = useAuth();
  const navigate = useNavigate();

  const [statusMessage, setStatusMessage] = useState('');
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);
  const [sending, setSending] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (firebaseUser?.emailVerified) {
      navigate(getDashboardPathForUser(firebaseUser, userProfile), { replace: true });
    }
  }, [firebaseUser, userProfile, navigate]);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const handleCheckStatus = async () => {
    setError('');
    setStatusMessage('');
    setChecking(true);
    try {
      const verified = await refreshVerificationStatus();
      const updatedUser = await refreshProfile();
      if (verified) {
        navigate(getDashboardPathForUser(updatedUser, userProfile), { replace: true });
      } else {
        setStatusMessage(
          'Your email is not verified yet. Please click the verification link in your inbox, then check again.'
        );
      }
    } catch (err) {
      setError(getFriendlyAuthError(err, 'Unable to refresh verification status.'));
    } finally {
      setChecking(false);
    }
  };

  const handleResend = async () => {
    setError('');
    setStatusMessage('');
    setSending(true);
    try {
      await resendVerificationEmail();
      setStatusMessage('A fresh verification email has been sent. Please check your inbox and spam folder.');
      setCooldown(60);
    } catch (err) {
      setError(getFriendlyAuthError(err, 'Could not resend verification email.'));
    } finally {
      setSending(false);
    }
  };

  const handleSignOut = async () => {
    await logoutUser();
    navigate('/login', { replace: true });
  };

  return (
    <div className="page-center">
      <div className="card auth-card">
        <div className="card-header" style={{ textAlign: 'center' }}>
          <div style={{ display: 'inline-flex', padding: '0.85rem', borderRadius: '50%', background: 'var(--primary-soft)', color: 'var(--primary)', marginBottom: '0.75rem' }}>
            <MailCheck size={34} />
          </div>
          <h1 className="card-title">Verify your email address</h1>
          <p className="card-subtitle">
            We sent a verification link to <strong>{firebaseUser?.email}</strong>.
          </p>
        </div>

        <div className="form-stack">
          {error && <AlertBanner type="danger">{error}</AlertBanner>}
          {statusMessage && <AlertBanner type="info">{statusMessage}</AlertBanner>}

          <div className="section-subcard text-sm">
            <strong>Next steps:</strong>
            <ol style={{ margin: '0.5rem 0 0', paddingLeft: '1.25rem' }}>
              <li>Open the email from Medi Reminder (Firebase Auth).</li>
              <li>Click the verification link inside the email.</li>
              <li>Return here and click <strong>Refresh Verification Status</strong>.</li>
            </ol>
          </div>

          <button
            type="button"
            className="btn btn-primary btn-full"
            onClick={handleCheckStatus}
            disabled={checking}
          >
            <RefreshCw size={18} />
            <span>{checking ? 'Checking status...' : "I've Verified — Refresh Status"}</span>
          </button>

          <button
            type="button"
            className="btn btn-secondary btn-full"
            onClick={handleResend}
            disabled={sending || cooldown > 0}
          >
            <Send size={18} />
            <span>
              {cooldown > 0
                ? `Resend available in ${cooldown}s`
                : sending
                  ? 'Sending email...'
                  : 'Resend Verification Email'}
            </span>
          </button>

          <button type="button" className="btn btn-secondary btn-full" onClick={handleSignOut}>
            <LogOut size={18} />
            <span>Sign Out / Return to Login</span>
          </button>
        </div>
      </div>
    </div>
  );
}
