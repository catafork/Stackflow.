import { useEffect, useState } from 'react';
import { ArrowLeft, Mail } from 'lucide-react';
import { Link } from 'react-router-dom';
import { AlertBanner } from '../../components/common/AlertBanner';
import { sendPasswordReset } from '../../services/authService';
import { getFriendlyAuthError } from '../../utils/authErrors';
import { validateEmail } from '../../utils/validation';

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const cleanEmail = email.trim();
    const emailErr = validateEmail(cleanEmail);
    if (emailErr) {
      setError(emailErr);
      return;
    }

    setLoading(true);
    try {
      await sendPasswordReset(cleanEmail);
      setSentTo(cleanEmail);
      setCooldown(60);
    } catch (err) {
      setSentTo('');
      setError(getFriendlyAuthError(err, 'Unable to send password reset email.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="page-center">
      <div className="card auth-card">
        <div className="card-header">
          <h1 className="card-title">Reset your password</h1>
          <p className="card-subtitle">
            Enter your account email address and we will send you a secure Firebase password reset
            link.
          </p>
        </div>

        <div className="form-stack">
          {error && <AlertBanner type="danger">{error}</AlertBanner>}

          {sentTo && (
            <AlertBanner type="success">
              <div>
                If an email/password account exists for <strong>{sentTo}</strong>, a password reset
                link has been sent.
              </div>
              <div className="text-sm mt-1">
                Important: Requesting a new link automatically expires any earlier reset email.
                Open only the <strong>newest email at the bottom</strong> of your Gmail thread (and
                check Spam/Junk if needed).
              </div>
            </AlertBanner>
          )}

          <form className="form-stack" onSubmit={handleSubmit} noValidate>
            <div className="form-field">
              <label htmlFor="reset-email" className="form-label">
                Email Address
              </label>
              <input
                id="reset-email"
                type="email"
                className="input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                required
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary btn-full"
              disabled={loading || cooldown > 0}
            >
              <Mail size={18} />
              <span>
                {loading
                  ? 'Sending reset link...'
                  : cooldown > 0
                    ? `Resend available in ${cooldown}s`
                    : sentTo
                      ? 'Resend Password Reset Email'
                      : 'Send Password Reset Email'}
              </span>
            </button>
          </form>

          <Link to="/login" className="btn btn-secondary btn-full">
            <ArrowLeft size={18} />
            <span>Back to Sign In</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
