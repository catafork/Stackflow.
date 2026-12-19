import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, ArrowLeft, CheckCircle2, Loader2, Mail } from 'lucide-react';
import AuthLayout from '../components/common/AuthLayout';
import { resetPassword } from '../services/authService';

export default function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    if (submitting) return;

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError('Please enter your email address.');
      return;
    }

    setError('');
    setSubmitting(true);

    try {
      await resetPassword(trimmedEmail);
      setSent(true);
    } catch (err) {
      setError(err.message || 'Unable to send reset link. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout>
      <div className="auth-header">
        <h2 className="auth-title">Reset your password</h2>
        <p className="auth-subtitle">
          Enter your email address and we will send you a password reset link.
        </p>
      </div>

      {error && (
        <div className="auth-alert auth-alert-error" role="alert">
          <AlertCircle size={18} aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {sent && (
        <div className="auth-alert auth-alert-success" role="status">
          <CheckCircle2 size={18} aria-hidden="true" />
          <span>
            If an account exists for that email address, a password reset link has been sent.
          </span>
        </div>
      )}

      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        <div className="auth-field">
          <label htmlFor="reset-email" className="auth-label">
            Email address
          </label>
          <div className="auth-input-wrap">
            <Mail size={18} className="auth-input-icon" aria-hidden="true" />
            <input
              id="reset-email"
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

        <button type="submit" className="auth-submit-btn" disabled={submitting}>
          {submitting ? (
            <>
              <Loader2 size={18} className="shared-spin" aria-hidden="true" />
              <span>Sending reset link...</span>
            </>
          ) : (
            <span>Send reset link</span>
          )}
        </button>
      </form>

      <p className="auth-footer-text">
        <Link to="/login" className="auth-link auth-back-link">
          <ArrowLeft size={16} aria-hidden="true" />
          <span>Return to sign in</span>
        </Link>
      </p>
    </AuthLayout>
  );
}
