import { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Camera,
  Eye,
  KeyRound,
  Link2,
  LogOut,
  Phone,
  ShieldCheck,
  Trash2,
  Type,
  User,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { GoogleAuthButton } from '../../components/auth/GoogleAuthButton';
import { PasswordInput } from '../../components/auth/PasswordInput';
import { PasswordStrengthMeter } from '../../components/auth/PasswordStrengthMeter';
import { AlertBanner } from '../../components/common/AlertBanner';
import { Modal } from '../../components/common/Modal';
import { StatusBadge } from '../../components/common/StatusBadge';
import { useAuth } from '../../hooks/useAuth';
import { apiService } from '../../services/apiService';
import {
  changeUserPassword,
  deleteUserAccount,
  linkGoogleToAccount,
  logoutUser,
} from '../../services/authService';
import { updateUserProfile, uploadProfilePicture } from '../../services/userService';
import { getFriendlyAuthError } from '../../utils/authErrors';
import { validatePassword, validatePhoneNumber } from '../../utils/validation';

export function SettingsPage() {
  const {
    firebaseUser,
    userProfile,
    setUserProfile,
    refreshProfile,
    accessibility,
    toggleAccessibility,
  } = useAuth();
  const navigate = useNavigate();
  const fileInputRef = useRef(null);

  const [phoneNumber, setPhoneNumber] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');

  const [securitySummary, setSecuritySummary] = useState(null);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletePassword, setDeletePassword] = useState('');

  const [busyAction, setBusyAction] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const providers = firebaseUser?.providerData?.map((p) => p.providerId) || [];
  const hasPasswordProvider = providers.includes('password');
  const hasGoogleProvider = providers.includes('google.com');

  useEffect(() => {
    if (userProfile?.phoneNumber) {
      setPhoneNumber(userProfile.phoneNumber);
    }
  }, [userProfile]);

  useEffect(() => {
    let active = true;
    async function loadSummary() {
      if (!firebaseUser) return;
      try {
        const token = await firebaseUser.getIdToken();
        const data = await apiService.getSecuritySummary(token);
        if (active) setSecuritySummary(data);
      } catch {
        // Express server optional when running client standalone
      }
    }
    loadSummary();
    return () => {
      active = false;
    };
  }, [firebaseUser]);

  const handlePhoneUpdate = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    const phoneErr = validatePhoneNumber(phoneNumber);
    if (phoneErr) {
      setError(phoneErr);
      return;
    }

    setBusyAction('phone');
    try {
      const saved = await updateUserProfile(firebaseUser.uid, { phoneNumber: phoneNumber.trim() });
      setUserProfile((prev) => (prev ? { ...prev, ...saved } : prev));
      setSuccess('Phone number updated successfully.');
    } catch (err) {
      setError(err.message || 'Unable to update phone number.');
    } finally {
      setBusyAction('');
    }
  };

  const handleAvatarUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setSuccess('');
    setBusyAction('avatar');
    try {
      const downloadUrl = await uploadProfilePicture(firebaseUser.uid, file);
      setUserProfile((prev) =>
        prev ? { ...prev, profileImage: downloadUrl, updatedAt: new Date() } : prev
      );
      setSuccess('Profile picture updated successfully.');
    } catch (err) {
      setError(err.message || 'Failed to upload image.');
    } finally {
      setBusyAction('');
    }
  };

  const handlePasswordChange = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (!currentPassword) {
      setError('Please enter your current password.');
      return;
    }
    const passErr = validatePassword(newPassword);
    if (passErr) {
      setError(passErr);
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError('New passwords do not match.');
      return;
    }

    setBusyAction('password');
    try {
      await changeUserPassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setSuccess('Your password has been updated securely.');
    } catch (err) {
      setError(getFriendlyAuthError(err, 'Could not change password.'));
    } finally {
      setBusyAction('');
    }
  };

  const handleLinkGoogle = async () => {
    setError('');
    setSuccess('');
    setBusyAction('link-google');
    try {
      await linkGoogleToAccount();
      await refreshProfile();
      setSuccess('Google account linked! You can now sign in using Continue with Google.');
    } catch (err) {
      setError(getFriendlyAuthError(err, 'Unable to link Google account.'));
    } finally {
      setBusyAction('');
    }
  };

  const handleDeleteAccount = async (e) => {
    e.preventDefault();
    setError('');

    if (deleteConfirmText.trim().toUpperCase() !== 'DELETE') {
      setError('Please type DELETE to confirm permanent account removal.');
      return;
    }

    setBusyAction('delete');
    try {
      await deleteUserAccount({
        currentPassword: deletePassword,
        role: userProfile?.role,
      });
      navigate('/login', { replace: true });
    } catch (err) {
      setError(getFriendlyAuthError(err, 'Could not delete account.'));
      setDeleteModalOpen(false);
    } finally {
      setBusyAction('');
    }
  };

  const handleLogout = async () => {
    await logoutUser();
    navigate('/login', { replace: true });
  };

  return (
    <div className="container">
      <div className="flex-between mb-2">
        <div>
          <h1 style={{ margin: 0, fontSize: '1.6rem' }}>Account Settings</h1>
          <p className="text-muted" style={{ margin: '0.25rem 0 0' }}>
            Manage security, linked login methods, accessibility, and account lifecycle
          </p>
        </div>
        <div className="flex-row">
          <Link to="/reminders?tab=preferences" className="btn btn-secondary btn-sm">
            <Bell size={16} />
            <span>Reminder Preferences</span>
          </Link>
          <Link to="/profile" className="btn btn-secondary btn-sm">
            <User size={16} />
            <span>Edit Full Profile</span>
          </Link>
        </div>
      </div>

      {error && (
        <div className="mb-2">
          <AlertBanner type="danger">{error}</AlertBanner>
        </div>
      )}
      {success && (
        <div className="mb-2">
          <AlertBanner type="success">{success}</AlertBanner>
        </div>
      )}

      <div className="settings-grid">
        <section className="card form-stack">
          <div className="flex-row">
            <Phone size={20} color="var(--primary)" />
            <h2 style={{ margin: 0, fontSize: '1.1rem' }}>Phone Number & Photo</h2>
          </div>

          <form className="form-stack" onSubmit={handlePhoneUpdate}>
            <div className="form-field">
              <label htmlFor="settings-phone" className="form-label">
                Phone Number
              </label>
              <input
                id="settings-phone"
                type="tel"
                className="input"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                required
              />
            </div>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={busyAction === 'phone'}
            >
              <span>{busyAction === 'phone' ? 'Updating...' : 'Update Phone Number'}</span>
            </button>
          </form>

          <div className="divider">profile photo</div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleAvatarUpload}
            style={{ display: 'none' }}
          />
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => fileInputRef.current?.click()}
            disabled={busyAction === 'avatar'}
          >
            <Camera size={18} />
            <span>{busyAction === 'avatar' ? 'Uploading photo...' : 'Update Profile Picture'}</span>
          </button>
        </section>

        <section className="card form-stack">
          <div className="flex-row">
            <KeyRound size={20} color="var(--primary)" />
            <h2 style={{ margin: 0, fontSize: '1.1rem' }}>Password & Sign-In Methods</h2>
          </div>

          <div className="section-subcard text-sm">
            <div className="flex-between mb-1">
              <span>Linked Providers</span>
              <div className="flex-row" style={{ gap: '0.35rem' }}>
                {hasPasswordProvider && <StatusBadge status="Email / Password" />}
                {hasGoogleProvider && <StatusBadge status="Google" />}
              </div>
            </div>
            {securitySummary?.lastSignInTime && (
              <div className="text-muted">
                Last sign-in: {new Date(securitySummary.lastSignInTime).toLocaleString()}
              </div>
            )}
          </div>

          {!hasGoogleProvider && (
            <GoogleAuthButton
              onClick={handleLinkGoogle}
              loading={busyAction === 'link-google'}
              label="Link Google Account"
            />
          )}

          {hasPasswordProvider ? (
            <form className="form-stack" onSubmit={handlePasswordChange}>
              <PasswordInput
                id="settings-current-pass"
                label="Current Password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Verify current password"
                autoComplete="current-password"
              />
              <PasswordInput
                id="settings-new-pass"
                label="New Password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Choose strong new password"
                autoComplete="new-password"
              />
              <PasswordStrengthMeter password={newPassword} />
              <PasswordInput
                id="settings-confirm-pass"
                label="Confirm New Password"
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
                placeholder="Repeat new password"
                autoComplete="new-password"
              />
              <button
                type="submit"
                className="btn btn-primary"
                disabled={busyAction === 'password'}
              >
                <span>{busyAction === 'password' ? 'Updating password...' : 'Change Password'}</span>
              </button>
            </form>
          ) : (
            <AlertBanner type="info">
              <div className="flex-row" style={{ gap: '0.4rem' }}>
                <Link2 size={16} />
                <span>
                  Your account signs in with Google. Password management is handled securely by your
                  Google account.
                </span>
              </div>
            </AlertBanner>
          )}
        </section>

        <section className="card form-stack">
          <div className="flex-row">
            <ShieldCheck size={20} color="var(--primary)" />
            <h2 style={{ margin: 0, fontSize: '1.1rem' }}>Accessibility & Session</h2>
          </div>

          <label className="checkbox-label section-subcard" style={{ justifyContent: 'space-between' }}>
            <span className="flex-row">
              <Type size={18} />
              <span>Larger Text Mode (Elderly Friendly)</span>
            </span>
            <input
              type="checkbox"
              checked={accessibility.largeText}
              onChange={() => toggleAccessibility('largeText')}
            />
          </label>

          <label className="checkbox-label section-subcard" style={{ justifyContent: 'space-between' }}>
            <span className="flex-row">
              <Eye size={18} />
              <span>High Contrast Interface</span>
            </span>
            <input
              type="checkbox"
              checked={accessibility.highContrast}
              onChange={() => toggleAccessibility('highContrast')}
            />
          </label>

          <button type="button" className="btn btn-secondary" onClick={handleLogout}>
            <LogOut size={18} />
            <span>Sign Out of Medi Alarm</span>
          </button>

          <div className="divider">danger zone</div>

          <button
            type="button"
            className="btn btn-danger-outline"
            onClick={() => setDeleteModalOpen(true)}
          >
            <Trash2 size={18} />
            <span>Delete Account Permanently</span>
          </button>
        </section>
      </div>

      <Modal
        open={deleteModalOpen}
        title="Confirm Account Deletion"
        onClose={() => setDeleteModalOpen(false)}
      >
        <form className="form-stack" onSubmit={handleDeleteAccount}>
          <AlertBanner type="danger">
            This permanently deletes your Medi Alarm profile, care connections, uploaded photo, and
            authentication account. This action cannot be undone.
          </AlertBanner>

          {hasPasswordProvider ? (
            <PasswordInput
              id="delete-password"
              label="Enter Current Password to Re-Authenticate"
              value={deletePassword}
              onChange={(e) => setDeletePassword(e.target.value)}
              placeholder="Your current password"
            />
          ) : (
            <p className="text-sm text-muted" style={{ margin: 0 }}>
              When you confirm, a Google re-authentication popup will open to verify your identity
              before deletion.
            </p>
          )}

          <div className="form-field">
            <label htmlFor="delete-confirm-input" className="form-label">
              Type <strong>DELETE</strong> to confirm
            </label>
            <input
              id="delete-confirm-input"
              type="text"
              className="input"
              value={deleteConfirmText}
              onChange={(e) => setDeleteConfirmText(e.target.value)}
              placeholder="DELETE"
              required
            />
          </div>

          <div className="flex-row">
            <button
              type="button"
              className="btn btn-secondary"
              style={{ flex: 1 }}
              onClick={() => setDeleteModalOpen(false)}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-danger"
              style={{ flex: 1 }}
              disabled={busyAction === 'delete'}
            >
              {busyAction === 'delete' ? 'Deleting...' : 'Permanently Delete'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
