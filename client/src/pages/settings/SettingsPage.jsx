import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Accessibility,
  Bell,
  Camera,
  CheckCircle2,
  Clock,
  Download,
  Globe,
  Info,
  KeyRound,
  Link2,
  Lock,
  LogOut,
  Mail,
  Monitor,
  Moon,
  Palette,
  Play,
  Save,
  ShieldCheck,
  Smartphone,
  Sun,
  Trash2,
  User,
  UserCog,
  Vibrate,
  Volume2,
} from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { GoogleAuthButton } from '../../components/auth/GoogleAuthButton';
import { PasswordInput } from '../../components/auth/PasswordInput';
import { PasswordStrengthMeter } from '../../components/auth/PasswordStrengthMeter';
import { AlertBanner } from '../../components/common/AlertBanner';
import { Avatar } from '../../components/common/Avatar';
import { Modal } from '../../components/common/Modal';
import { StatusBadge } from '../../components/common/StatusBadge';
import { PermissionMatrix } from '../../components/connections/PermissionMatrix';
import { VoiceAlarmSelector } from '../../components/profile/VoiceAlarmSelector';
import { usePreferences } from '../../context/PreferencesContext';
import { useAuth } from '../../hooks/useAuth';
import { useConnections } from '../../hooks/useConnections';
import { useEmergencyContacts } from '../../hooks/useEmergencyContacts';
import { useNotifications } from '../../hooks/useNotifications';
import { useReminders } from '../../hooks/useReminders';
import { SUPPORTED_LANGUAGES } from '../../i18n/translations';
import { apiService } from '../../services/apiService';
import {
  changeUserPassword,
  deleteUserAccount,
  linkGoogleToAccount,
  logoutUser,
  resendVerificationEmail,
  sendPasswordReset,
} from '../../services/authService';
import {
  leaveConnectionAsGrantee,
  revokeOrDeclineConnection,
  updateConnectionPermissions,
  upsertOwnerPermissionsForConnectedUser,
} from '../../services/connectionService';
import {
  getBrowserNotificationStatus,
  listUserNotificationTokens,
  registerFcmDeviceToken,
  removeNotificationToken,
} from '../../services/notificationService';
import { updateUserProfile, uploadProfilePicture } from '../../services/userService';
import { isVibrationSupported, playAlarmTone, triggerVibration } from '../../utils/alarmAudio';
import { getFriendlyAuthError } from '../../utils/authErrors';
import { COMMON_TIMEZONES, formatTime12Hour, getBrowserTimezone } from '../../utils/medicineValidation';
import {
  getAutoTimesForFrequency,
  ROUTINE_SLOTS,
  sanitizeRoutineTimes,
} from '../../utils/routineTimes';
import { buildMutualFamilyMembers } from '../../utils/familyConnections';
import {
  MISSED_WINDOW_OPTIONS,
  SNOOZE_DURATION_OPTIONS,
  SOUND_TONE_OPTIONS,
} from '../../utils/reminderEngine';
import {
  getProfileTagLabel,
  PROFILE_TAGS,
  validatePassword,
  validatePhoneNumber,
} from '../../utils/validation';

const NOTIFICATION_TOGGLE_ITEMS = [
  { key: 'medicineReminders', label: 'Medicine reminders', desc: 'Upcoming and due medicine alerts.' },
  { key: 'missedMedicineAlerts', label: 'Missed medicine alerts', desc: 'Alerts when a dose passes its confirmation window.' },
  { key: 'refillAlerts', label: 'Refill notifications', desc: 'Low supply and run-out estimate alerts.' },
  { key: 'familyUpdates', label: 'Family activity updates', desc: 'Authorized Taken/Skipped updates from connected users.' },
  { key: 'connectionRequests', label: 'Connection requests', desc: 'New invitations, approvals, and removals.' },
  { key: 'medicineScheduleUpdates', label: 'Medicine schedule updates', desc: 'Changes to medicine plans and timings.' },
  { key: 'prescriptionUpdates', label: 'Prescription updates', desc: 'Attached or updated prescription references.' },
  { key: 'permissionChanges', label: 'Permission changes', desc: 'When a connected user grants or revokes access.' },
  { key: 'messageNotifications', label: 'Message notifications', desc: 'New private messages from connected users.' },
];

const FONT_SCALE_OPTIONS = [
  { value: 'small', key: 'font.small', sample: '14px', previewSize: '0.88rem' },
  { value: 'default', key: 'font.default', sample: '15.5px', previewSize: '1rem' },
  { value: 'large', key: 'font.large', sample: '17.5px', previewSize: '1.14rem' },
  { value: 'xlarge', key: 'font.xlarge', sample: '19.5px', previewSize: '1.26rem' },
];

const PRIVACY_DEFAULT_ITEMS = [
  {
    key: 'defaultShareBasicInfo',
    label: 'Suggest basic profile details on new approvals',
    desc: 'Name and contact label. You still review every permission individually.',
  },
  {
    key: 'defaultShareEmergencyContact',
    label: 'Allow emergency contact sharing preset',
    desc: 'Off by default so emergency contacts stay strictly private unless granted.',
  },
  {
    key: 'defaultShareMedicines',
    label: 'Include medicine schedules in approval checklist',
    desc: 'Off by default (least-privilege). Never automatically applied without approval.',
  },
  {
    key: 'defaultShareHistory',
    label: 'Include reminder history in approval checklist',
    desc: 'Off by default. Always requires your explicit confirmation per connection.',
  },
  {
    key: 'defaultShareNotifications',
    label: 'Share activity notifications by default',
    desc: 'Off by default so caregivers only get alerts when explicitly permitted.',
  },
];

function PillSwitch({ checked, onChange, disabled = false, ariaLabel }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={Boolean(checked)}
      aria-label={ariaLabel}
      className={`toggle-switch ${checked ? 'on' : ''}`}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <span className="toggle-thumb" />
    </button>
  );
}

export function SettingsPage() {
  const { firebaseUser, userProfile, setUserProfile, refreshProfile } = useAuth();
  const {
    settings,
    routineTimes,
    resolvedTheme,
    privacy,
    updateSettings,
    updateRoutineTimes,
    updatePrivacy,
    t,
  } = usePreferences();
  const {
    preferences: notifPrefs,
    updatePreferences: saveNotifPrefs,
  } = useNotifications();
  const {
    medicines,
    preferences: remPrefs,
    updatePreferences: saveRemPrefs,
  } = useReminders({
    targetUserId: firebaseUser?.uid || null,
    canView: Boolean(firebaseUser?.uid),
    canSync: false,
    canRecord: false,
  });
  const { activeIncoming, activeOutgoing } = useConnections();
  const connectedPeopleForPrivacy = useMemo(
    () =>
      buildMutualFamilyMembers({
        activeIncoming,
        activeOutgoing,
        currentUid: firebaseUser?.uid || '',
      }),
    [activeIncoming, activeOutgoing, firebaseUser?.uid]
  );
  const { contacts: emergencyContacts } = useEmergencyContacts(
    firebaseUser?.uid || null,
    Boolean(firebaseUser?.uid)
  );

  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const fileInputRef = useRef(null);

  const SECTIONS = useMemo(
    () => [
      { id: 'profile', label: t('settings.section.profile'), icon: User },
      { id: 'security', label: t('settings.section.security'), icon: KeyRound },
      { id: 'notifications', label: t('settings.section.notifications'), icon: Bell },
      { id: 'sound', label: t('settings.section.sound'), icon: Volume2 },
      { id: 'appearance', label: t('settings.section.appearance'), icon: Palette },
      { id: 'accessibility', label: t('settings.section.accessibility'), icon: Accessibility },
      { id: 'language', label: t('settings.section.language'), icon: Globe },
      { id: 'privacy', label: t('settings.section.privacy'), icon: Lock },
      { id: 'account', label: t('settings.section.account'), icon: UserCog },
    ],
    [t]
  );

  const requestedSection = searchParams.get('section');
  const activeSection = SECTIONS.some((s) => s.id === requestedSection)
    ? requestedSection
    : 'profile';

  const setActiveSection = (sectionId) => {
    setError('');
    setSuccess('');
    setSearchParams({ section: sectionId }, { replace: true });
  };

  // Profile form state
  const [profileForm, setProfileForm] = useState({
    fullName: '',
    username: '',
    phoneNumber: '',
    profileTag: 'patient',
    dateOfBirth: '',
    address: '',
  });

  // Security state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [securitySummary, setSecuritySummary] = useState(null);

  // Notification devices state
  const [fcmTokens, setFcmTokens] = useState([]);
  const [browserNotifStatus, setBrowserNotifStatus] = useState(getBrowserNotificationStatus);

  // Sound & Alarm draft
  const [soundDraft, setSoundDraft] = useState(remPrefs);
  const [routineDraft, setRoutineDraft] = useState(() => sanitizeRoutineTimes(routineTimes));

  // Privacy expanded connection ID
  const [expandedConnId, setExpandedConnId] = useState('');

  // Account deletion modal
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletePassword, setDeletePassword] = useState('');

  const [busyAction, setBusyAction] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const providers = firebaseUser?.providerData?.map((p) => p.providerId) || [];
  const hasPasswordProvider = providers.includes('password');
  const hasGoogleProvider = providers.includes('google.com');
  const vibrationSupported = isVibrationSupported();

  const timezoneOptions = useMemo(() => {
    const browserTz = getBrowserTimezone();
    const list = new Set([...COMMON_TIMEZONES, browserTz, soundDraft?.timezone || 'UTC']);
    return [...list].filter(Boolean);
  }, [soundDraft?.timezone]);

  useEffect(() => {
    if (!userProfile) return;
    setProfileForm({
      fullName: userProfile.fullName || '',
      username: userProfile.username || '',
      phoneNumber: userProfile.phoneNumber || '',
      profileTag: userProfile.profileTag || userProfile.role || 'patient',
      dateOfBirth: userProfile.dateOfBirth || '',
      address: userProfile.address || '',
    });
  }, [userProfile]);

  useEffect(() => {
    setSoundDraft(remPrefs);
  }, [remPrefs]);

  useEffect(() => {
    setRoutineDraft(sanitizeRoutineTimes(routineTimes));
  }, [routineTimes]);

  useEffect(() => {
    let active = true;
    async function loadMeta() {
      if (!firebaseUser) return;
      try {
        const token = await firebaseUser.getIdToken();
        const data = await apiService.getSecuritySummary(token);
        if (active) setSecuritySummary(data);
      } catch {
        // Optional when Express server is not running
      }
      try {
        const tokens = await listUserNotificationTokens(firebaseUser.uid);
        if (active) setFcmTokens(tokens);
      } catch {
        // Ignore if no tokens yet
      }
    }
    loadMeta();
    return () => {
      active = false;
    };
  }, [firebaseUser]);

  // --- Section 1: Profile Handlers ---
  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (profileForm.fullName.trim().length < 2) {
      setError('Full name must be at least 2 characters.');
      return;
    }
    const phoneErr = validatePhoneNumber(profileForm.phoneNumber);
    if (phoneErr) {
      setError(phoneErr);
      return;
    }
    if (profileForm.username.trim() && !/^[a-zA-Z0-9._-]{3,32}$/.test(profileForm.username.trim())) {
      setError('Username must be 3–32 characters using letters, numbers, dots, hyphens, or underscores.');
      return;
    }

    setBusyAction('profile');
    try {
      const saved = await updateUserProfile(firebaseUser.uid, {
        fullName: profileForm.fullName.trim(),
        username: profileForm.username.trim(),
        phoneNumber: profileForm.phoneNumber.trim(),
        profileTag: profileForm.profileTag,
        dateOfBirth: profileForm.dateOfBirth.trim(),
        address: profileForm.address.trim(),
      });
      setUserProfile((prev) => (prev ? { ...prev, ...saved } : prev));
      setSuccess('Profile settings saved. Changing a profile tag never changes any access permissions.');
    } catch (err) {
      setError(err.message || 'Unable to save profile settings.');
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
      setError(err.message || 'Failed to upload profile photo.');
    } finally {
      setBusyAction('');
    }
  };

  // --- Section 2: Security Handlers ---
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

  const handleSendPasswordReset = async () => {
    if (!firebaseUser?.email) return;
    setError('');
    setSuccess('');
    setBusyAction('reset-email');
    try {
      await sendPasswordReset(firebaseUser.email);
      setSuccess(`Password reset email sent to ${firebaseUser.email}.`);
    } catch (err) {
      setError(getFriendlyAuthError(err, 'Could not send password reset email.'));
    } finally {
      setBusyAction('');
    }
  };

  const handleResendVerification = async () => {
    setError('');
    setSuccess('');
    setBusyAction('verify-email');
    try {
      await resendVerificationEmail();
      setSuccess('Verification email sent. Check your inbox and spam folder.');
    } catch (err) {
      setError(getFriendlyAuthError(err, 'Could not send verification email.'));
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
      setSuccess('Google account linked! You can now sign in with Google.');
    } catch (err) {
      setError(getFriendlyAuthError(err, 'Unable to link Google account.'));
    } finally {
      setBusyAction('');
    }
  };

  const handleRevokeOtherSessions = async () => {
    setError('');
    setSuccess('');
    setBusyAction('revoke-sessions');
    try {
      const token = await firebaseUser.getIdToken(true);
      await apiService.revokeOtherSessions(token);
      setSuccess(
        'Refresh tokens revoked across other sessions. Other devices will need to sign in again.'
      );
    } catch (err) {
      setError(
        err.message === 'Failed to fetch' || err.code === 'ADMIN_SDK_UNCONFIGURED'
          ? 'Revoking other sessions requires the Medi Reminder backend server with Firebase Admin SDK credentials configured.'
          : err.message || 'Unable to revoke other sessions.'
      );
    } finally {
      setBusyAction('');
    }
  };

  // --- Section 3: Notification Handlers ---
  const handleToggleNotifPref = async (key, nextVal) => {
    setError('');
    setSuccess('');
    try {
      await saveNotifPrefs({ ...notifPrefs, [key]: nextVal });
    } catch (err) {
      setError(err.message || 'Unable to update notification preference.');
    }
  };

  const handleEnableBrowserPush = async () => {
    setError('');
    setSuccess('');
    setBusyAction('fcm-register');
    try {
      const res = await registerFcmDeviceToken(firebaseUser.uid);
      setBrowserNotifStatus(getBrowserNotificationStatus());
      const tokens = await listUserNotificationTokens(firebaseUser.uid);
      setFcmTokens(tokens);
      setSuccess(res.message || 'Browser notifications enabled.');
    } catch (err) {
      setError(err.message || 'Unable to enable browser notifications.');
    } finally {
      setBusyAction('');
    }
  };

  const handleRemoveToken = async (tokenId) => {
    setError('');
    try {
      await removeNotificationToken(tokenId);
      setFcmTokens((prev) => prev.filter((item) => item.id !== tokenId));
      setSuccess('Removed device push registration.');
    } catch (err) {
      setError(err.message || 'Unable to remove device token.');
    }
  };

  // --- Section 4: Sound & Alarm Handlers ---
  const handleSaveSoundSettings = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setBusyAction('sound');
    try {
      await saveRemPrefs(soundDraft);
      setSuccess('Sound and alarm preferences saved and synced.');
    } catch (err) {
      setError(err.message || 'Unable to save sound & alarm preferences.');
    } finally {
      setBusyAction('');
    }
  };

  const handleSaveRoutineTimes = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setBusyAction('routine');
    try {
      await updateRoutineTimes(routineDraft);
      setSuccess(
        'Default routine times (Wake-up, Lunch, Dinner, Sleeping) saved! New medicines will auto-select times from these defaults.'
      );
    } catch (err) {
      setError(err.message || 'Unable to save routine times.');
    } finally {
      setBusyAction('');
    }
  };

  const handlePreviewSound = async () => {
    const played = await playAlarmTone(soundDraft.soundTone || 'gentle_chime', {
      volume: (soundDraft.soundVolume ?? 80) / 100,
    });
    if (!played && soundDraft.soundTone !== 'silent') {
      setError('Audio playback was blocked or muted by your browser.');
    }
  };

  const handleTestVibration = () => {
    if (!vibrationSupported) {
      setError('This browser or device does not support the Web Vibration API.');
      return;
    }
    triggerVibration([200, 100, 200]);
  };

  // --- Section 5, 6, 7: Appearance / Accessibility / Language ---
  const handleUpdateUserPref = async (patch, message = '') => {
    setError('');
    setSuccess('');
    try {
      await updateSettings(patch);
      if (message) setSuccess(message);
    } catch (err) {
      setError(err.message || 'Unable to sync preference.');
    }
  };

  // --- Section 8: Privacy & Permissions (Equal for Patient, Family Member, and Pharmacist) ---
  const handlePermissionChange = async (member, nextPerms) => {
    setError('');
    setSuccess('');
    setBusyAction(`perm-${member.uid}`);
    try {
      if (member.incomingConn) {
        const id = member.incomingConn.id || member.incomingConn.accessId;
        await updateConnectionPermissions(id, nextPerms, {
          ...member.incomingConn,
          ownerName: userProfile?.fullName || member.incomingConn.ownerName,
        });
      } else {
        await upsertOwnerPermissionsForConnectedUser({
          ownerUid: firebaseUser.uid,
          ownerProfile: userProfile,
          targetPerson: {
            uid: member.uid,
            name: member.name,
            email: member.email,
            photo: member.photo,
            tag: member.tag,
            relationship: member.relationship,
          },
          permissions: nextPerms,
        });
      }
      setSuccess(`Updated permissions for ${member.name || 'connected user'}.`);
    } catch (err) {
      setError(err.message || 'Unable to update connection permissions.');
    } finally {
      setBusyAction('');
    }
  };

  const handleRevokeConnection = async (member) => {
    setError('');
    setSuccess('');
    setBusyAction(`revoke-${member.uid}`);
    try {
      if (member.incomingConn) {
        await revokeOrDeclineConnection(
          member.incomingConn.id || member.incomingConn.accessId,
          'revoked',
          member.incomingConn
        );
      }
      if (member.outgoingConn) {
        await leaveConnectionAsGrantee(
          member.outgoingConn.id || member.outgoingConn.accessId,
          member.outgoingConn,
          'revoked'
        );
      }
      setSuccess(`Access immediately revoked for ${member.name || 'connected user'}.`);
    } catch (err) {
      setError(err.message || 'Unable to revoke connection.');
    } finally {
      setBusyAction('');
    }
  };

  const handleTogglePrivacyDefault = async (key, nextVal) => {
    setError('');
    try {
      await updatePrivacy({ [key]: nextVal });
    } catch (err) {
      setError(err.message || 'Unable to save privacy preference.');
    }
  };

  // --- Section 9: Export Data, Logout, Delete Account ---
  const handleExportPersonalData = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      application: 'Medi Reminder',
      account: {
        userId: firebaseUser?.uid || '',
        email: firebaseUser?.email || '',
        emailVerified: Boolean(firebaseUser?.emailVerified),
        fullName: userProfile?.fullName || '',
        username: userProfile?.username || '',
        phoneNumber: userProfile?.phoneNumber || '',
        profileTag: userProfile?.profileTag || userProfile?.role || 'patient',
        dateOfBirth: userProfile?.dateOfBirth || '',
        address: userProfile?.address || '',
      },
      preferences: {
        appSettings: settings,
        privacyDefaults: privacy,
        notificationPreferences: notifPrefs,
        reminderPreferences: remPrefs,
      },
      emergencyContacts: emergencyContacts.map((c) => ({
        fullName: c.fullName,
        relationship: c.relationship || '',
        phoneNumber: c.phoneNumber,
        email: c.email || '',
        notes: c.notes || '',
        priority: c.priority,
      })),
      medicines: medicines.map((m) => ({
        medicineId: m.medicineId,
        medicineName: m.medicineName,
        genericName: m.genericName || '',
        strength: m.strength || '',
        dosageInstructions: m.dosageInstructions || '',
        frequency: m.frequency || '',
        status: m.status,
        startDate: m.startDate || '',
        endDate: m.endDate || '',
      })),
      connectionsSummary: {
        peopleWithAccessToMyData: activeIncoming.map((c) => ({
          name: c.granteeName || 'Connected User',
          status: c.accessStatus,
          permissions: c.permissions,
        })),
        peopleWhoseDataICanAccess: activeOutgoing.map((c) => ({
          name: c.ownerName || 'Connected User',
          status: c.accessStatus,
          permissions: c.permissions,
        })),
      },
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const dateSlug = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `medi-alarm-personal-data-${dateSlug}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setSuccess('Personal data exported as JSON.');
  };

  const handleLogout = async () => {
    await logoutUser();
    navigate('/login', { replace: true });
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

  return (
    <div className="container">
      <div className="page-header">
        <div>
          <h1 className="card-title">{t('settings.title')}</h1>
          <p className="card-subtitle">{t('settings.subtitle')}</p>
        </div>
        <div className="page-header-actions">
          <Link to="/emergency" className="btn btn-secondary btn-sm">
            <span>{t('emergency.title')}</span>
          </Link>
          <Link to="/profile" className="btn btn-secondary btn-sm">
            <User size={16} />
            <span>{t('nav.profile')}</span>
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

      <div className="settings-shell">
        {/* 9-Section Navigation Rail */}
        <nav className="settings-sidebar" aria-label="Settings sections">
          {SECTIONS.map((sec) => {
            const Icon = sec.icon;
            const isActive = activeSection === sec.id;
            return (
              <button
                key={sec.id}
                type="button"
                className={`settings-nav-btn ${isActive ? 'active' : ''}`}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => setActiveSection(sec.id)}
              >
                <Icon size={18} aria-hidden="true" />
                <span>{sec.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Active Section Content */}
        <div className="settings-content">
          {/* 1. PROFILE SETTINGS */}
          {activeSection === 'profile' && (
            <section className="card form-stack" aria-labelledby="sec-profile-heading">
              <div className="card-top">
                <div className="card-top-title">
                  <User size={20} color="var(--primary)" />
                  <h2 id="sec-profile-heading">{t('settings.section.profile')}</h2>
                </div>
                <span className="badge badge-info">
                  {getProfileTagLabel(profileForm.profileTag)}
                </span>
              </div>

              <div className="flex-row" style={{ gap: '1rem', flexWrap: 'wrap' }}>
                <Avatar
                  name={userProfile?.fullName || firebaseUser?.email}
                  src={userProfile?.profileImage}
                  size="lg"
                />
                <div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleAvatarUpload}
                    style={{ display: 'none' }}
                  />
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={busyAction === 'avatar'}
                  >
                    <Camera size={16} />
                    <span>
                      {busyAction === 'avatar' ? 'Uploading...' : 'Change Profile Picture'}
                    </span>
                  </button>
                  <div className="text-muted text-sm mt-1">
                    JPG, PNG, or WebP up to 5 MB.
                  </div>
                </div>
              </div>

              <form className="form-stack" onSubmit={handleSaveProfile}>
                <div className="form-grid-2">
                  <div className="form-field">
                    <label className="form-label" htmlFor="set-fullName">
                      Full Name *
                    </label>
                    <input
                      id="set-fullName"
                      type="text"
                      className="input"
                      value={profileForm.fullName}
                      onChange={(e) =>
                        setProfileForm((p) => ({ ...p, fullName: e.target.value }))
                      }
                      required
                    />
                  </div>
                  <div className="form-field">
                    <label className="form-label" htmlFor="set-username">
                      Username (Optional)
                    </label>
                    <input
                      id="set-username"
                      type="text"
                      className="input"
                      placeholder="e.g., arsal_care"
                      value={profileForm.username}
                      onChange={(e) =>
                        setProfileForm((p) => ({ ...p, username: e.target.value }))
                      }
                    />
                  </div>
                </div>

                <div className="form-grid-2">
                  <div className="form-field">
                    <label className="form-label" htmlFor="set-email">
                      Email Address
                    </label>
                    <input
                      id="set-email"
                      type="email"
                      className="input"
                      value={firebaseUser?.email || ''}
                      disabled
                    />
                  </div>
                  <div className="form-field">
                    <label className="form-label" htmlFor="set-phone">
                      Phone Number *
                    </label>
                    <input
                      id="set-phone"
                      type="tel"
                      className="input"
                      value={profileForm.phoneNumber}
                      onChange={(e) =>
                        setProfileForm((p) => ({ ...p, phoneNumber: e.target.value }))
                      }
                      required
                    />
                  </div>
                </div>

                <div className="form-field">
                  <span className="form-label">Profile Tag (Editable Label Only)</span>
                  <div className="role-grid">
                    {PROFILE_TAGS.map((tag) => {
                      const selected = profileForm.profileTag === tag.value;
                      return (
                        <button
                          key={tag.value}
                          type="button"
                          className={`role-option ${selected ? 'selected' : ''}`}
                          onClick={() =>
                            setProfileForm((p) => ({ ...p, profileTag: tag.value }))
                          }
                        >
                          <span className="role-option-title">{tag.label}</span>
                          <span className="role-option-desc">{tag.description}</span>
                        </button>
                      );
                    })}
                  </div>
                  <span className="field-hint">
                    Patient, Family Member, and Pharmacist are display labels only. Switching your
                    tag never changes your capabilities or grants access to anyone else’s data.
                  </span>
                </div>

                <div className="form-grid-2">
                  <div className="form-field">
                    <label className="form-label" htmlFor="set-dob">
                      Date of Birth (Optional)
                    </label>
                    <input
                      id="set-dob"
                      type="date"
                      className="input"
                      value={profileForm.dateOfBirth}
                      onChange={(e) =>
                        setProfileForm((p) => ({ ...p, dateOfBirth: e.target.value }))
                      }
                    />
                  </div>
                  <div className="form-field">
                    <label className="form-label" htmlFor="set-address">
                      Address (Optional)
                    </label>
                    <input
                      id="set-address"
                      type="text"
                      className="input"
                      placeholder="City, street, or neighborhood"
                      value={profileForm.address}
                      onChange={(e) =>
                        setProfileForm((p) => ({ ...p, address: e.target.value }))
                      }
                    />
                  </div>
                </div>

                <div className="form-actions">
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={busyAction === 'profile'}
                  >
                    <Save size={16} />
                    <span>
                      {busyAction === 'profile' ? t('common.saving') : t('common.save')}
                    </span>
                  </button>
                </div>
              </form>
            </section>
          )}

          {/* 2. ACCOUNT & SECURITY */}
          {activeSection === 'security' && (
            <>
              <section className="card form-stack" aria-labelledby="sec-security-heading">
                <div className="card-top">
                  <div className="card-top-title">
                    <KeyRound size={20} color="var(--primary)" />
                    <h2 id="sec-security-heading">{t('settings.section.security')}</h2>
                  </div>
                  <StatusBadge
                    status={firebaseUser?.emailVerified ? 'Verified' : 'Unverified'}
                  />
                </div>

                <div className="section-subcard form-stack" style={{ gap: '0.6rem' }}>
                  <div className="flex-between" style={{ flexWrap: 'wrap', gap: '0.5rem' }}>
                    <div className="flex-row" style={{ gap: '0.5rem' }}>
                      <Mail size={16} color="var(--primary)" />
                      <span>
                        <strong>{firebaseUser?.email}</strong>
                      </span>
                    </div>
                    {!firebaseUser?.emailVerified && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-xs"
                        disabled={busyAction === 'verify-email'}
                        onClick={handleResendVerification}
                      >
                        Resend Verification Email
                      </button>
                    )}
                  </div>

                  <div className="flex-between" style={{ flexWrap: 'wrap', gap: '0.5rem' }}>
                    <span className="text-muted text-sm">Linked Sign-In Methods</span>
                    <div className="flex-row" style={{ gap: '0.4rem' }}>
                      {hasPasswordProvider && <StatusBadge status="Email / Password" />}
                      {hasGoogleProvider && <StatusBadge status="Google" />}
                    </div>
                  </div>

                  {(securitySummary?.lastSignInTime || firebaseUser?.metadata?.lastSignInTime) && (
                    <div className="text-muted text-sm">
                      Last sign-in:{' '}
                      {new Date(
                        securitySummary?.lastSignInTime || firebaseUser.metadata.lastSignInTime
                      ).toLocaleString()}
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
                    <h3 style={{ margin: '0.25rem 0 0', fontSize: '1rem' }}>Change Password</h3>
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
                    <div className="flex-row" style={{ flexWrap: 'wrap', gap: '0.65rem' }}>
                      <button
                        type="submit"
                        className="btn btn-primary"
                        disabled={busyAction === 'password'}
                      >
                        <span>
                          {busyAction === 'password' ? 'Updating...' : 'Change Password'}
                        </span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={busyAction === 'reset-email'}
                        onClick={handleSendPasswordReset}
                      >
                        <span>
                          {busyAction === 'reset-email'
                            ? 'Sending...'
                            : 'Send Password Reset Email'}
                        </span>
                      </button>
                    </div>
                  </form>
                ) : (
                  <AlertBanner type="info">
                    <div className="flex-row" style={{ gap: '0.4rem' }}>
                      <Link2 size={16} />
                      <span>
                        Your account signs in with Google. Passwords are managed securely through
                        your Google account.
                      </span>
                    </div>
                  </AlertBanner>
                )}
              </section>

              <section className="card form-stack">
                <div className="card-top">
                  <div className="card-top-title">
                    <ShieldCheck size={20} color="var(--primary)" />
                    <h3>Active Sessions</h3>
                  </div>
                </div>
                <p className="text-muted text-sm" style={{ margin: 0 }}>
                  Passwords are never stored in Cloud Firestore — Firebase Authentication handles
                  all credentials securely. You can sign out of this browser or revoke refresh
                  tokens on other signed-in devices.
                </p>
                <div className="flex-row" style={{ flexWrap: 'wrap', gap: '0.65rem' }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={busyAction === 'revoke-sessions'}
                    onClick={handleRevokeOtherSessions}
                  >
                    <Smartphone size={16} />
                    <span>
                      {busyAction === 'revoke-sessions'
                        ? 'Revoking...'
                        : 'Log Out Other Sessions'}
                    </span>
                  </button>
                  <button type="button" className="btn btn-secondary" onClick={handleLogout}>
                    <LogOut size={16} />
                    <span>{t('nav.signOut')}</span>
                  </button>
                </div>
              </section>
            </>
          )}

          {/* 3. NOTIFICATION SETTINGS */}
          {activeSection === 'notifications' && (
            <section className="card form-stack" aria-labelledby="sec-notif-heading">
              <div className="card-top">
                <div className="card-top-title">
                  <Bell size={20} color="var(--primary)" />
                  <h2 id="sec-notif-heading">{t('settings.section.notifications')}</h2>
                </div>
                <span className="badge badge-neutral">Owner-Controlled</span>
              </div>

              <p className="text-muted text-sm" style={{ margin: 0 }}>
                Customize which in-app and push notifications you receive. Connected users can never
                modify your notification preferences.
              </p>

              <div className="form-stack" style={{ gap: '0.45rem' }}>
                {NOTIFICATION_TOGGLE_ITEMS.map((item) => (
                  <div
                    key={item.key}
                    className="perm-switch-row"
                    style={{
                      padding: '0.7rem 0.85rem',
                      borderRadius: '14px',
                      border: '1px solid var(--border-subtle)',
                      background: 'var(--surface-muted)',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '0.92rem' }}>{item.label}</div>
                      <div className="text-muted text-sm">{item.desc}</div>
                    </div>
                    <PillSwitch
                      checked={Boolean(notifPrefs?.[item.key])}
                      ariaLabel={item.label}
                      onChange={(val) => handleToggleNotifPref(item.key, val)}
                    />
                  </div>
                ))}
              </div>

              <div className="divider">push preview privacy & devices</div>

              <div
                className="perm-switch-row"
                style={{
                  padding: '0.75rem 0.9rem',
                  borderRadius: '14px',
                  border: '1px solid var(--primary-border)',
                  background: 'var(--primary-soft)',
                }}
              >
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.92rem' }}>
                    Hide sensitive medicine details in push previews
                  </div>
                  <div className="text-muted text-sm">
                    Recommended: keeps medicine names and dosages off your lock screen.
                  </div>
                </div>
                <PillSwitch
                  checked={Boolean(notifPrefs?.hideSensitivePushPreviews)}
                  ariaLabel="Hide sensitive medicine details in push previews"
                  onChange={(val) => handleToggleNotifPref('hideSensitivePushPreviews', val)}
                />
              </div>

              <div className="flex-between" style={{ flexWrap: 'wrap', gap: '0.75rem' }}>
                <div>
                  <strong>Browser / Web Push Permission:</strong>{' '}
                  <StatusBadge
                    status={
                      browserNotifStatus.supported
                        ? browserNotifStatus.permission
                        : 'unsupported'
                    }
                  />
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={busyAction === 'fcm-register' || !browserNotifStatus.supported}
                  onClick={handleEnableBrowserPush}
                >
                  <Bell size={15} />
                  <span>
                    {busyAction === 'fcm-register'
                      ? 'Enabling...'
                      : 'Enable Browser / FCM Push'}
                  </span>
                </button>
              </div>

              {fcmTokens.length > 0 && (
                <div className="form-stack" style={{ gap: '0.5rem' }}>
                  <div className="form-label">Registered Push Devices ({fcmTokens.length})</div>
                  {fcmTokens.map((tok) => (
                    <div
                      key={tok.id}
                      className="flex-between"
                      style={{
                        padding: '0.6rem 0.85rem',
                        borderRadius: '12px',
                        border: '1px solid var(--border-subtle)',
                      }}
                    >
                      <span className="text-sm text-muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {tok.deviceLabel || 'Web Browser'}
                      </span>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        style={{ color: 'var(--danger)' }}
                        onClick={() => handleRemoveToken(tok.id)}
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* 4. SOUND, ALARM & DEFAULT ROUTINE TIMES */}
          {activeSection === 'sound' && (
            <>
              <section className="card form-stack" aria-labelledby="sec-routine-heading">
                <div className="card-top">
                  <div className="card-top-title">
                    <Clock size={20} color="var(--primary)" />
                    <h2 id="sec-routine-heading">Default Daily Routine Times</h2>
                  </div>
                  <span className="badge badge-info">Auto-Select</span>
                </div>

                <p className="text-muted text-sm" style={{ margin: 0 }}>
                  Set your usual <strong>Wake-up</strong>, <strong>Lunch</strong>,{' '}
                  <strong>Dinner</strong>, and <strong>Sleeping</strong> times. When adding a
                  medicine, Medi Reminder automatically selects reminder times matching the Prescribed
                  Frequency.
                </p>

                <form className="form-stack" onSubmit={handleSaveRoutineTimes}>
                  <div className="form-grid-2">
                    {ROUTINE_SLOTS.map((slot) => (
                      <div key={slot.key} className="form-field">
                        <label className="form-label" htmlFor={`settings-rt-${slot.key}`}>
                          {slot.label}
                        </label>
                        <input
                          id={`settings-rt-${slot.key}`}
                          type="time"
                          className="input"
                          value={routineDraft[slot.key]}
                          onChange={(e) =>
                            setRoutineDraft((prev) => ({ ...prev, [slot.key]: e.target.value }))
                          }
                          required
                        />
                        <span className="field-hint">{slot.hint}</span>
                      </div>
                    ))}
                  </div>

                  <div className="section-subcard text-sm">
                    <strong>Auto-Select Preview by Prescribed Frequency:</strong>
                    <div
                      className="form-grid-2"
                      style={{ gap: '0.45rem', marginTop: '0.5rem' }}
                    >
                      {['Once daily', 'Twice daily', 'Three times daily', 'Four times daily'].map(
                        (freq) => (
                          <div key={freq}>
                            <span className="text-muted">{freq}:</span>{' '}
                            <strong>
                              {getAutoTimesForFrequency(freq, routineDraft)
                                .map((tm) => formatTime12Hour(tm))
                                .join(', ')}
                            </strong>
                          </div>
                        )
                      )}
                    </div>
                  </div>

                  <div className="form-actions">
                    <button
                      type="submit"
                      className="btn btn-primary"
                      disabled={busyAction === 'routine'}
                    >
                      <Save size={16} />
                      <span>
                        {busyAction === 'routine' ? 'Saving...' : 'Save Routine Times'}
                      </span>
                    </button>
                  </div>
                </form>
              </section>

              <section className="card form-stack" aria-labelledby="sec-sound-heading">
              <div className="card-top">
                <div className="card-top-title">
                  <Volume2 size={20} color="var(--primary)" />
                  <h2 id="sec-sound-heading">{t('settings.section.sound')}</h2>
                </div>
              </div>

              <AlertBanner type="info">
                <div className="flex-row" style={{ gap: '0.45rem', alignItems: 'flex-start' }}>
                  <Info size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
                  <span>
                    <strong>Web Browser Limitation:</strong> Sound previews, volume scaling, and
                    vibration apply while Medi Reminder is open in a supported browser. Web apps cannot
                    override device mute switches or guarantee alarms when the browser is fully
                    closed. Changing sound settings never alters prescribed medicine schedules.
                  </span>
                </div>
              </AlertBanner>

              <VoiceAlarmSelector compact />

              <div className="divider" />

              <form className="form-stack" onSubmit={handleSaveSoundSettings}>
                <div
                  className="perm-switch-row"
                  style={{
                    padding: '0.75rem 0.9rem',
                    borderRadius: '14px',
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--surface-muted)',
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700 }}>Reminder Alarm Sound</div>
                    <div className="text-muted text-sm">
                      Play a tone when a scheduled medicine reminder becomes due.
                    </div>
                  </div>
                  <PillSwitch
                    checked={Boolean(soundDraft.soundEnabled)}
                    ariaLabel="Enable reminder sound"
                    onChange={(val) => setSoundDraft((p) => ({ ...p, soundEnabled: val }))}
                  />
                </div>

                <div className="form-grid-2">
                  <div className="form-field">
                    <label className="form-label" htmlFor="sound-tone">
                      Reminder Sound Tone
                    </label>
                    <select
                      id="sound-tone"
                      className="select"
                      value={soundDraft.soundTone || 'gentle_chime'}
                      onChange={(e) =>
                        setSoundDraft((p) => ({ ...p, soundTone: e.target.value }))
                      }
                    >
                      {SOUND_TONE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="form-field" style={{ justifyContent: 'flex-end' }}>
                    <label className="form-label" htmlFor="sound-volume">
                      Reminder Volume: <strong>{soundDraft.soundVolume ?? 80}%</strong>
                    </label>
                    <div className="flex-row" style={{ gap: '0.65rem' }}>
                      <input
                        id="sound-volume"
                        type="range"
                        min="0"
                        max="100"
                        step="5"
                        className="range-slider"
                        value={soundDraft.soundVolume ?? 80}
                        onChange={(e) =>
                          setSoundDraft((p) => ({ ...p, soundVolume: Number(e.target.value) }))
                        }
                      />
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={handlePreviewSound}
                      >
                        <Play size={15} />
                        <span>Preview</span>
                      </button>
                    </div>
                  </div>
                </div>

                <div
                  className="perm-switch-row"
                  style={{
                    padding: '0.75rem 0.9rem',
                    borderRadius: '14px',
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--surface-muted)',
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <Vibrate size={16} />
                      <span>Vibration Alerts</span>
                    </div>
                    <div className="text-muted text-sm">
                      {vibrationSupported
                        ? 'Vibrate supported mobile devices when an alarm triggers.'
                        : 'Not supported on this desktop/browser (setting is still synced for your mobile devices).'}
                    </div>
                  </div>
                  <div className="flex-row" style={{ gap: '0.5rem' }}>
                    {vibrationSupported && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        onClick={handleTestVibration}
                      >
                        Test
                      </button>
                    )}
                    <PillSwitch
                      checked={Boolean(soundDraft.vibrationEnabled)}
                      ariaLabel="Enable vibration alerts"
                      onChange={(val) =>
                        setSoundDraft((p) => ({ ...p, vibrationEnabled: val }))
                      }
                    />
                  </div>
                </div>

                <div className="form-grid-2">
                  <div className="form-field">
                    <label className="form-label" htmlFor="sound-snooze">
                      Default Snooze Duration
                    </label>
                    <select
                      id="sound-snooze"
                      className="select"
                      value={soundDraft.snoozeDurationMinutes || 10}
                      onChange={(e) =>
                        setSoundDraft((p) => ({
                          ...p,
                          snoozeDurationMinutes: Number(e.target.value),
                        }))
                      }
                    >
                      {SNOOZE_DURATION_OPTIONS.map((mins) => (
                        <option key={mins} value={mins}>
                          {mins} minutes
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="form-field">
                    <label className="form-label" htmlFor="sound-max-snooze">
                      Maximum Snooze Attempts
                    </label>
                    <select
                      id="sound-max-snooze"
                      className="select"
                      value={soundDraft.maxSnoozeAttempts ?? 3}
                      onChange={(e) =>
                        setSoundDraft((p) => ({
                          ...p,
                          maxSnoozeAttempts: Number(e.target.value),
                        }))
                      }
                    >
                      {[0, 1, 2, 3, 4, 5, 6, 8, 10].map((n) => (
                        <option key={n} value={n}>
                          {n === 0 ? 'Disable snooze (0)' : `${n} times`}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="form-grid-2">
                  <div className="form-field">
                    <label className="form-label" htmlFor="sound-missed-win">
                      Missed Reminder Window
                    </label>
                    <select
                      id="sound-missed-win"
                      className="select"
                      value={soundDraft.missedWindowMinutes || 60}
                      onChange={(e) =>
                        setSoundDraft((p) => ({
                          ...p,
                          missedWindowMinutes: Number(e.target.value),
                        }))
                      }
                    >
                      {MISSED_WINDOW_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="form-field">
                    <label className="form-label" htmlFor="sound-timezone">
                      Reminder Timezone
                    </label>
                    <select
                      id="sound-timezone"
                      className="select"
                      value={soundDraft.timezone || getBrowserTimezone()}
                      onChange={(e) =>
                        setSoundDraft((p) => ({ ...p, timezone: e.target.value }))
                      }
                    >
                      {timezoneOptions.map((tz) => (
                        <option key={tz} value={tz}>
                          {tz}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="form-actions">
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={busyAction === 'sound'}
                  >
                    <Save size={16} />
                    <span>
                      {busyAction === 'sound' ? t('common.saving') : t('common.save')}
                    </span>
                  </button>
                </div>
              </form>
              </section>
            </>
          )}

          {/* 5. APPEARANCE (LIGHT / DARK / SYSTEM) */}
          {activeSection === 'appearance' && (
            <section className="card form-stack" aria-labelledby="sec-appearance-heading">
              <div className="card-top">
                <div className="card-top-title">
                  <Palette size={20} color="var(--primary)" />
                  <h2 id="sec-appearance-heading">{t('settings.section.appearance')}</h2>
                </div>
                <span className="badge badge-info">
                  Active: {resolvedTheme === 'dark' ? 'Dark' : 'Light'}
                </span>
              </div>

              <p className="text-muted text-sm" style={{ margin: 0 }}>
                Choose a display theme applied across all pages and synchronized to your signed-in
                devices.
              </p>

              <div className="theme-option-grid" role="radiogroup" aria-label="Color theme">
                {[
                  {
                    value: 'light',
                    label: t('theme.light'),
                    desc: 'Bright clean healthcare palette for daytime reading.',
                    icon: Sun,
                  },
                  {
                    value: 'dark',
                    label: t('theme.dark'),
                    desc: 'Low-glare dark surfaces comfortable at night.',
                    icon: Moon,
                  },
                  {
                    value: 'system',
                    label: t('theme.system'),
                    desc: 'Automatically matches your device OS preference.',
                    icon: Monitor,
                  },
                ].map((opt) => {
                  const Icon = opt.icon;
                  const selected = settings.theme === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      className={`choice-card-btn ${selected ? 'selected' : ''}`}
                      onClick={() =>
                        handleUpdateUserPref({ theme: opt.value }, `Theme switched to ${opt.label}.`)
                      }
                    >
                      <div className="flex-between" style={{ width: '100%' }}>
                        <Icon size={22} color={selected ? 'var(--primary)' : 'var(--text-muted)'} />
                        {selected && <CheckCircle2 size={18} color="var(--primary)" />}
                      </div>
                      <strong style={{ marginTop: '0.25rem' }}>{opt.label}</strong>
                      <span className="text-muted text-sm">{opt.desc}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* 6. ACCESSIBILITY (FONT SCALE, HIGH CONTRAST, REDUCED MOTION) */}
          {activeSection === 'accessibility' && (
            <section className="card form-stack" aria-labelledby="sec-a11y-heading">
              <div className="card-top">
                <div className="card-top-title">
                  <Accessibility size={20} color="var(--primary)" />
                  <h2 id="sec-a11y-heading">{t('settings.section.accessibility')}</h2>
                </div>
              </div>

              <div className="form-field">
                <span className="form-label">Text & Font Size</span>
                <div className="font-scale-grid" role="radiogroup" aria-label="Font size">
                  {FONT_SCALE_OPTIONS.map((opt) => {
                    const selected = settings.fontSize === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        className={`choice-card-btn ${selected ? 'selected' : ''}`}
                        onClick={() =>
                          handleUpdateUserPref(
                            { fontSize: opt.value },
                            `Font size set to ${t(opt.key)}.`
                          )
                        }
                      >
                        <span style={{ fontSize: opt.previewSize, fontWeight: 800 }}>Aa</span>
                        <strong>{t(opt.key)}</strong>
                        <span className="text-muted text-sm">{opt.sample}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div
                className="perm-switch-row"
                style={{
                  padding: '0.8rem 0.95rem',
                  borderRadius: '14px',
                  border: '1px solid var(--border-subtle)',
                  background: 'var(--surface-muted)',
                }}
              >
                <div>
                  <div style={{ fontWeight: 700 }}>{t('a11y.highContrast')}</div>
                  <div className="text-muted text-sm">
                    Strengthens text, border, and button contrast for clearer visibility in both
                    Light and Dark themes.
                  </div>
                </div>
                <PillSwitch
                  checked={Boolean(settings.highContrast)}
                  ariaLabel={t('a11y.highContrast')}
                  onChange={(val) =>
                    handleUpdateUserPref(
                      { highContrast: val },
                      val ? 'High contrast enabled.' : 'High contrast disabled.'
                    )
                  }
                />
              </div>

              <div
                className="perm-switch-row"
                style={{
                  padding: '0.8rem 0.95rem',
                  borderRadius: '14px',
                  border: '1px solid var(--border-subtle)',
                  background: 'var(--surface-muted)',
                }}
              >
                <div>
                  <div style={{ fontWeight: 700 }}>{t('a11y.reducedMotion')}</div>
                  <div className="text-muted text-sm">
                    Minimizes page transitions and motion effects across Medi Reminder.
                  </div>
                </div>
                <PillSwitch
                  checked={Boolean(settings.reducedMotion)}
                  ariaLabel={t('a11y.reducedMotion')}
                  onChange={(val) =>
                    handleUpdateUserPref(
                      { reducedMotion: val },
                      val ? 'Reduced motion enabled.' : 'Reduced motion disabled.'
                    )
                  }
                />
              </div>

              <div className="section-subcard text-sm text-muted">
                <strong>Built-in Accessibility Guarantees:</strong> Keyboard navigation with visible
                focus outlines, ARIA labels on interactive switches and dialogs, generous tap
                targets on medicine reminders and emergency contacts, and paired icons + text labels
                so statuses never rely on color alone.
              </div>
            </section>
          )}

          {/* 7. LANGUAGE SETTINGS */}
          {activeSection === 'language' && (
            <section className="card form-stack" aria-labelledby="sec-lang-heading">
              <div className="card-top">
                <div className="card-top-title">
                  <Globe size={20} color="var(--primary)" />
                  <h2 id="sec-lang-heading">{t('settings.section.language')}</h2>
                </div>
              </div>

              <p className="text-muted text-sm" style={{ margin: 0 }}>
                {t('settings.languageDesc')}
              </p>

              <div className="form-grid-2" role="radiogroup" aria-label="Interface language">
                {SUPPORTED_LANGUAGES.map((lang) => {
                  const selected = settings.language === lang.code;
                  return (
                    <button
                      key={lang.code}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      className={`choice-card-btn ${selected ? 'selected' : ''}`}
                      onClick={() =>
                        handleUpdateUserPref(
                          { language: lang.code },
                          lang.code === 'ne'
                            ? 'भाषा नेपालीमा परिवर्तन गरियो।'
                            : 'Language updated to English.'
                        )
                      }
                    >
                      <div className="flex-between" style={{ width: '100%' }}>
                        <strong style={{ fontSize: '1.08rem' }}>{lang.nativeLabel}</strong>
                        {selected && <CheckCircle2 size={18} color="var(--primary)" />}
                      </div>
                      <span className="text-muted text-sm">{lang.label}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* 8. PRIVACY & PERMISSIONS */}
          {activeSection === 'privacy' && (
            <>
              <section className="card form-stack" aria-labelledby="sec-privacy-heading">
                <div className="card-top">
                  <div className="card-top-title">
                    <Lock size={20} color="var(--primary)" />
                    <h2 id="sec-privacy-heading">{t('settings.section.privacy')}</h2>
                  </div>
                  <Link to="/connections" className="btn btn-secondary btn-sm">
                    Manage Connections
                  </Link>
                </div>

                <p className="text-muted text-sm" style={{ margin: 0 }}>
                  You have full control over what connected users can access. All permissions are
                  enforced directly by Firebase Security Rules and take effect immediately when
                  changed or revoked. Profile tags never grant access automatically.
                </p>

                {connectedPeopleForPrivacy.length === 0 ? (
                  <div className="section-subcard text-sm text-muted">
                    No connected users yet. When you connect with someone on the{' '}
                    <Link to="/connections">Family</Link> page, you can manage the permissions you
                    grant them here.
                  </div>
                ) : (
                  <div className="form-stack">
                    {connectedPeopleForPrivacy.map((member) => {
                      const isExpanded = expandedConnId === member.uid;
                      const grantedCount = Object.values(member.grantedByMe || {}).filter(Boolean).length;
                      return (
                        <div
                          key={member.uid}
                          style={{
                            border: '1px solid var(--border-subtle)',
                            borderRadius: '16px',
                            padding: '1rem',
                            background: 'var(--surface-muted)',
                          }}
                        >
                          <div
                            className="flex-between"
                            style={{ flexWrap: 'wrap', gap: '0.75rem' }}
                          >
                            <div className="flex-row" style={{ gap: '0.75rem' }}>
                              <Avatar
                                name={member.name || 'Connected User'}
                                src={member.photo}
                                size="sm"
                              />
                              <div>
                                <strong>{member.name || 'Connected User'}</strong>
                                <div className="text-muted text-sm">
                                  {getProfileTagLabel(member.tag)} · {grantedCount} permissions
                                  granted by you
                                </div>
                              </div>
                            </div>

                            <div className="flex-row" style={{ gap: '0.45rem' }}>
                              <button
                                type="button"
                                className="btn btn-secondary btn-xs"
                                onClick={() =>
                                  setExpandedConnId(isExpanded ? '' : member.uid)
                                }
                              >
                                {isExpanded ? 'Hide Permissions' : 'Edit Permissions'}
                              </button>
                              <button
                                type="button"
                                className="btn btn-danger-outline btn-xs"
                                disabled={busyAction === `revoke-${member.uid}`}
                                onClick={() => handleRevokeConnection(member)}
                              >
                                Revoke Access
                              </button>
                            </div>
                          </div>

                          {isExpanded && (
                            <div style={{ marginTop: '1rem' }}>
                              <PermissionMatrix
                                permissions={member.grantedByMe}
                                editable
                                disabled={busyAction === `perm-${member.uid}`}
                                onChange={(nextPerms) =>
                                  handlePermissionChange(member, nextPerms)
                                }
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className="card form-stack">
                <h3 style={{ margin: 0, fontSize: '1.05rem' }}>
                  Least-Privilege Approval Defaults
                </h3>
                <p className="text-muted text-sm" style={{ margin: 0 }}>
                  Personal defaults saved to your account. Nothing is ever shared automatically
                  until you explicitly approve a connection request.
                </p>
                <div className="form-stack" style={{ gap: '0.45rem' }}>
                  {PRIVACY_DEFAULT_ITEMS.map((item) => (
                    <div
                      key={item.key}
                      className="perm-switch-row"
                      style={{
                        padding: '0.7rem 0.85rem',
                        borderRadius: '14px',
                        border: '1px solid var(--border-subtle)',
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>{item.label}</div>
                        <div className="text-muted text-sm">{item.desc}</div>
                      </div>
                      <PillSwitch
                        checked={Boolean(privacy?.[item.key])}
                        ariaLabel={item.label}
                        onChange={(val) => handleTogglePrivacyDefault(item.key, val)}
                      />
                    </div>
                  ))}
                </div>
              </section>
            </>
          )}

          {/* 9. ACCOUNT MANAGEMENT (EXPORT, RETENTION POLICY, LOGOUT, DELETE) */}
          {activeSection === 'account' && (
            <section className="card form-stack" aria-labelledby="sec-account-heading">
              <div className="card-top">
                <div className="card-top-title">
                  <UserCog size={20} color="var(--primary)" />
                  <h2 id="sec-account-heading">{t('settings.section.account')}</h2>
                </div>
              </div>

              <div className="section-subcard form-stack" style={{ gap: '0.45rem' }}>
                <div className="flex-between">
                  <span className="text-muted text-sm">Account Email</span>
                  <strong className="text-sm">{firebaseUser?.email}</strong>
                </div>
                <div className="flex-between">
                  <span className="text-muted text-sm">Profile Tag</span>
                  <strong className="text-sm">
                    {getProfileTagLabel(userProfile?.profileTag || userProfile?.role)}
                  </strong>
                </div>
                <div className="flex-between">
                  <span className="text-muted text-sm">Tracked Medicines</span>
                  <strong className="text-sm">{medicines.length}</strong>
                </div>
                <div className="flex-between">
                  <span className="text-muted text-sm">Emergency Contacts</span>
                  <strong className="text-sm">{emergencyContacts.length}</strong>
                </div>
              </div>

              <div
                className="flex-between"
                style={{
                  padding: '0.9rem 1rem',
                  borderRadius: '14px',
                  border: '1px solid var(--border-subtle)',
                  background: 'var(--surface-muted)',
                  gap: '0.75rem',
                  flexWrap: 'wrap',
                }}
              >
                <div>
                  <strong>{t('settings.exportData')}</strong>
                  <div className="text-muted text-sm">
                    Download a JSON copy of your profile, settings, medicines, emergency contacts,
                    and connection permissions.
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleExportPersonalData}
                >
                  <Download size={16} />
                  <span>Download JSON</span>
                </button>
              </div>

              <div className="section-subcard text-sm">
                <strong>Account Deletion & Data Retention Policy:</strong>
                <p className="text-muted" style={{ margin: '0.35rem 0 0' }}>
                  Deleting your account permanently removes your Medi Reminder user profile, profile
                  photo, personal settings, emergency contacts, active invite codes, and Firebase
                  Authentication credentials, and immediately revokes all care connections. Recent
                  re-authentication is required before deletion.
                </p>
              </div>

              <div className="flex-row" style={{ flexWrap: 'wrap', gap: '0.75rem' }}>
                <button type="button" className="btn btn-secondary" onClick={handleLogout}>
                  <LogOut size={17} />
                  <span>{t('nav.signOut')}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-danger-outline"
                  onClick={() => setDeleteModalOpen(true)}
                >
                  <Trash2 size={17} />
                  <span>{t('settings.deleteAccount')}</span>
                </button>
              </div>
            </section>
          )}
        </div>
      </div>

      {/* Permanent Account Deletion Modal */}
      <Modal
        open={deleteModalOpen}
        title="Confirm Account Deletion"
        onClose={() => setDeleteModalOpen(false)}
      >
        <form className="form-stack" onSubmit={handleDeleteAccount}>
          <AlertBanner type="danger">
            This permanently deletes your Medi Reminder profile, emergency contacts, settings, care
            connections, uploaded photo, and authentication account. This action cannot be undone.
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
