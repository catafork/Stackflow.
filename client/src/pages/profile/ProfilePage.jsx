import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  Bell,
  Camera,
  CheckCircle2,
  ChevronRight,
  FileText,
  HeartPulse,
  History,
  Package,
  Pencil,
  Save,
  Settings,
  ShieldCheck,
  Stethoscope,
  Users,
} from 'lucide-react';
import { AlertBanner } from '../../components/common/AlertBanner';
import { Modal } from '../../components/common/Modal';
import { VoiceAlarmSelector } from '../../components/profile/VoiceAlarmSelector';
import { usePreferences } from '../../context/PreferencesContext';
import { useAuth } from '../../hooks/useAuth';
import { useEmergencyContacts } from '../../hooks/useEmergencyContacts';
import { getLocalizedProfileTagLabel } from '../../i18n/translations';
import {
  getActiveCareInvites,
  updateUserProfile,
  uploadProfilePicture,
} from '../../services/userService';
import {
  getProfileTagLabel,
  PROFILE_TAGS,
  validatePhoneNumber,
} from '../../utils/validation';

const TAG_ICONS = {
  patient: ShieldCheck,
  family_member: Users,
  pharmacist: Stethoscope,
};

export function ProfilePage() {
  const { firebaseUser, userProfile, setUserProfile } = useAuth();
  const { t, language } = usePreferences();
  const { primaryContact, contacts: emergencyContacts } = useEmergencyContacts(
    firebaseUser?.uid || null,
    Boolean(firebaseUser?.uid)
  );
  const fileInputRef = useRef(null);

  const [editOpen, setEditOpen] = useState(false);
  const [activeInviteCode, setActiveInviteCode] = useState('');
  const [form, setForm] = useState({
    profileTag: 'patient',
    fullName: '',
    phoneNumber: '',
    dateOfBirth: '',
    emergencyContact: '',
    address: '',
    relationship: '',
    pharmacyName: '',
    licenseNumber: '',
    specialization: '',
    pharmacyPhone: '',
    pharmacyAddress: '',
    yearsOfExperience: '',
    notes: '',
  });

  const [saving, setSaving] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    if (!firebaseUser?.uid) return;
    getActiveCareInvites(firebaseUser.uid)
      .then((list) => {
        if (list?.[0]?.inviteCode) setActiveInviteCode(list[0].inviteCode);
      })
      .catch(() => {});
  }, [firebaseUser?.uid]);

  useEffect(() => {
    if (!userProfile) return;
    setForm({
      profileTag: userProfile.profileTag || userProfile.role || 'patient',
      fullName: userProfile.fullName || '',
      phoneNumber: userProfile.phoneNumber || '',
      dateOfBirth: userProfile.dateOfBirth || '',
      emergencyContact: userProfile.emergencyContact || '',
      address: userProfile.address || '',
      relationship: userProfile.relationship || '',
      pharmacyName: userProfile.pharmacyName || '',
      licenseNumber: userProfile.professionalInformation?.licenseNumber || '',
      specialization: userProfile.professionalInformation?.specialization || '',
      pharmacyPhone: userProfile.professionalInformation?.pharmacyPhone || '',
      pharmacyAddress: userProfile.professionalInformation?.pharmacyAddress || '',
      yearsOfExperience: userProfile.professionalInformation?.yearsOfExperience || '',
      notes: userProfile.professionalInformation?.notes || '',
    });
  }, [userProfile]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
  };

  const handleAvatarUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setSuccess('');
    setUploadProgress(0);
    try {
      const downloadUrl = await uploadProfilePicture(firebaseUser.uid, file, setUploadProgress);
      setUserProfile((prev) =>
        prev ? { ...prev, profileImage: downloadUrl, updatedAt: new Date() } : prev
      );
      setSuccess('Profile picture updated.');
    } catch (err) {
      setError(err.message || 'Could not upload profile picture.');
    } finally {
      setUploadProgress(null);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (form.fullName.trim().length < 2) {
      setError('Full name must be at least 2 characters.');
      return;
    }

    const phoneErr = validatePhoneNumber(form.phoneNumber);
    if (phoneErr) {
      setError(phoneErr);
      return;
    }

    const updates = {
      profileTag: form.profileTag,
      role: form.profileTag,
      fullName: form.fullName.trim(),
      phoneNumber: form.phoneNumber.trim(),
      dateOfBirth: form.dateOfBirth,
      emergencyContact: form.emergencyContact.trim(),
      address: form.address.trim(),
      relationship: form.relationship.trim(),
      pharmacyName: form.pharmacyName.trim(),
      professionalInformation: {
        licenseNumber: form.licenseNumber.trim(),
        specialization: form.specialization.trim(),
        pharmacyPhone: form.pharmacyPhone.trim(),
        pharmacyAddress: form.pharmacyAddress.trim(),
        yearsOfExperience: form.yearsOfExperience.trim(),
        notes: form.notes.trim(),
      },
    };

    setSaving(true);
    try {
      const saved = await updateUserProfile(firebaseUser.uid, updates);
      setUserProfile((prev) => (prev ? { ...prev, ...saved } : prev));
      setSuccess('Profile updated.');
      setEditOpen(false);
    } catch (err) {
      setError(err.message || 'Unable to save profile updates.');
    } finally {
      setSaving(false);
    }
  };

  const initials = (userProfile?.fullName || 'U')
    .split(' ')
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const currentTagLabel = getProfileTagLabel(userProfile?.profileTag || userProfile?.role);

  return (
    <div className="container" style={{ maxWidth: '820px' }}>
      <div className="home-greeting">
        <h1>Profile &amp; Settings</h1>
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

      {/* 1. Soft Ice-Blue Profile Card (Inspired by Screenshot 6) */}
      <section className="profile-hero-card mb-2" aria-label="Profile overview">
        <div className="flex-row" style={{ gap: '1rem', minWidth: 0 }}>
          <div className="avatar-camera-wrap">
            {userProfile?.profileImage ? (
              <img
                src={userProfile.profileImage}
                alt={userProfile.fullName}
                className="avatar"
              />
            ) : (
              <span className="avatar avatar-teal" aria-hidden="true">
                {initials}
              </span>
            )}
            <span className="presence-dot online" />
            <button
              type="button"
              className="avatar-camera-btn"
              onClick={() => fileInputRef.current?.click()}
              aria-label="Upload profile picture"
              title="Change photo"
            >
              <Camera size={12} />
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={handleAvatarUpload}
            />
          </div>

          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 800, fontSize: '1.15rem' }}>
              {userProfile?.fullName || 'Medi Reminder User'}
            </div>
            <div className="text-muted text-sm" style={{ wordBreak: 'break-word' }}>
              {getLocalizedProfileTagLabel(userProfile?.profileTag || userProfile?.role, language)} · {userProfile?.email || firebaseUser?.email}
            </div>
            {uploadProgress !== null && (
              <div className="text-sm" style={{ color: 'var(--primary)', marginTop: '0.2rem' }}>
                Uploading photo ({Math.round(uploadProgress)}%)...
              </div>
            )}
            <div style={{ marginTop: '0.35rem', fontSize: '0.88rem', fontWeight: 700, color: 'var(--primary)' }}>
              {activeInviteCode ? (
                <Link to="/connections">Invite Code: {activeInviteCode}</Link>
              ) : (
                <Link to="/connections">Get Invitation Code ›</Link>
              )}
            </div>
          </div>
        </div>

        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => setEditOpen(true)}
          aria-label="Edit profile"
          title="Edit profile & tag"
        >
          <Pencil size={18} color="var(--text-muted)" />
        </button>
      </section>

      {/* Voice Alarm Picker (Default: Nepali Female, select & preview all voices) */}
      <VoiceAlarmSelector />

      {/* 2. Grouped "Health & Care Sections" List (Inspired by Screenshot 6) */}
      <h2 style={{ margin: '0.35rem 0 0.75rem', fontSize: '1.15rem', fontWeight: 800 }}>
        {t('profile.healthMenu')}
      </h2>

      <nav className="care-menu-card" aria-label="Health and Care Sections">
        <Link to="/reminders" className="care-menu-row">
          <div className="care-menu-left">
            <CheckCircle2 size={22} color="#0d9488" />
            <div>
              <div className="care-menu-title">{t('reminders.title')}</div>
              <div className="care-menu-sub">{t('profile.remindersDesc')}</div>
            </div>
          </div>
          <ChevronRight size={18} color="var(--text-muted)" />
        </Link>

        <Link to="/reports" className="care-menu-row">
          <div className="care-menu-left">
            <BarChart3 size={22} color="#15803d" />
            <div>
              <div className="care-menu-title">{t('reports.title')}</div>
              <div className="care-menu-sub">{t('profile.reportsDesc')}</div>
            </div>
          </div>
          <ChevronRight size={18} color="var(--text-muted)" />
        </Link>

        <Link to="/medical-reports" className="care-menu-row">
          <div className="care-menu-left">
            <FileText size={22} color="#7c3aed" />
            <div>
              <div className="care-menu-title">{t('medicalReports.title')}</div>
              <div className="care-menu-sub">{t('profile.medicalReportsDesc')}</div>
            </div>
          </div>
          <ChevronRight size={18} color="var(--text-muted)" />
        </Link>

        <Link to="/refills" className="care-menu-row">
          <div className="care-menu-left">
            <Package size={22} color="#2563eb" />
            <div>
              <div className="care-menu-title">{t('refills.title')}</div>
              <div className="care-menu-sub">{t('profile.refillsDesc')}</div>
            </div>
          </div>
          <ChevronRight size={18} color="var(--text-muted)" />
        </Link>

        <Link to="/emergency" className="care-menu-row">
          <div className="care-menu-left">
            <HeartPulse size={22} color="#dc2626" />
            <div>
              <div className="care-menu-title">{t('emergency.title')}</div>
              <div className="care-menu-sub">
                {primaryContact
                  ? `${primaryContact.fullName} (${primaryContact.phoneNumber}) · ${emergencyContacts.length}`
                  : t('profile.emergencyDesc')}
              </div>
            </div>
          </div>
          <ChevronRight size={18} color="var(--text-muted)" />
        </Link>

        <Link to="/reports?tab=connected" className="care-menu-row">
          <div className="care-menu-left">
            <Activity size={22} color="#2563eb" />
            <div>
              <div className="care-menu-title">{t('family.monitoringTitle')}</div>
              <div className="care-menu-sub">{t('reports.subtitle')}</div>
            </div>
          </div>
          <ChevronRight size={18} color="var(--text-muted)" />
        </Link>

        <Link to="/notifications" className="care-menu-row">
          <div className="care-menu-left">
            <Bell size={22} color="#d97706" />
            <div>
              <div className="care-menu-title">{t('notifications.title')}</div>
              <div className="care-menu-sub">{t('profile.notificationsDesc')}</div>
            </div>
          </div>
          <ChevronRight size={18} color="var(--text-muted)" />
        </Link>

        <Link to="/history" className="care-menu-row">
          <div className="care-menu-left">
            <History size={22} color="#475569" />
            <div>
              <div className="care-menu-title">Medicine History &amp; Audit Log</div>
              <div className="care-menu-sub">Complete history of doses &amp; schedule changes</div>
            </div>
          </div>
          <ChevronRight size={18} color="var(--text-muted)" />
        </Link>

        <Link to="/settings" className="care-menu-row">
          <div className="care-menu-left">
            <Settings size={22} color="#475569" />
            <div>
              <div className="care-menu-title">Settings &amp; Accessibility</div>
              <div className="care-menu-sub">
                Dark mode, font size, Nepali/English, sound, privacy &amp; security
              </div>
            </div>
          </div>
          <ChevronRight size={18} color="var(--text-muted)" />
        </Link>
      </nav>

      {/* Clean Edit Profile & Editable Tag Modal */}
      <Modal
        open={editOpen}
        title="Edit Profile & Care Details"
        onClose={() => !saving && setEditOpen(false)}
      >
        <form className="form-stack" onSubmit={handleSubmit}>
          <div>
            <div className="label">Profile Tag (Editable Display Label)</div>
            <div className="tag-pill-group">
              {PROFILE_TAGS.map((tag) => {
                const Icon = TAG_ICONS[tag.value] || ShieldCheck;
                const active = form.profileTag === tag.value;
                return (
                  <button
                    key={tag.value}
                    type="button"
                    className={`tag-pill-btn ${active ? 'active' : ''}`}
                    onClick={() => setForm((p) => ({ ...p, profileTag: tag.value }))}
                  >
                    <Icon size={15} />
                    <span>{tag.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="form-grid-2">
            <div>
              <label className="label" htmlFor="prof-name">Full Name *</label>
              <input
                id="prof-name"
                name="fullName"
                className="input"
                value={form.fullName}
                onChange={handleChange}
                required
              />
            </div>
            <div>
              <label className="label" htmlFor="prof-phone">Phone Number *</label>
              <input
                id="prof-phone"
                name="phoneNumber"
                className="input"
                value={form.phoneNumber}
                onChange={handleChange}
                required
              />
            </div>
            <div>
              <label className="label" htmlFor="prof-dob">Date of Birth</label>
              <input
                id="prof-dob"
                name="dateOfBirth"
                type="date"
                className="input"
                value={form.dateOfBirth}
                onChange={handleChange}
              />
            </div>
            <div>
              <label className="label" htmlFor="prof-emergency">Emergency Contact</label>
              <input
                id="prof-emergency"
                name="emergencyContact"
                className="input"
                placeholder="Name & phone number"
                value={form.emergencyContact}
                onChange={handleChange}
              />
            </div>
          </div>

          <div>
            <label className="label" htmlFor="prof-address">Residential Address</label>
            <input
              id="prof-address"
              name="address"
              className="input"
              placeholder="City, street address"
              value={form.address}
              onChange={handleChange}
            />
          </div>

          {form.profileTag === 'pharmacist' && (
            <div className="form-grid-2">
              <div>
                <label className="label" htmlFor="prof-pharmacy">Pharmacy Name</label>
                <input
                  id="prof-pharmacy"
                  name="pharmacyName"
                  className="input"
                  value={form.pharmacyName}
                  onChange={handleChange}
                />
              </div>
              <div>
                <label className="label" htmlFor="prof-license">License Number</label>
                <input
                  id="prof-license"
                  name="licenseNumber"
                  className="input"
                  value={form.licenseNumber}
                  onChange={handleChange}
                />
              </div>
            </div>
          )}

          <div className="form-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setEditOpen(false)}
              disabled={saving}
            >
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              <Save size={15} />
              <span>{saving ? 'Saving...' : 'Save Changes'}</span>
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
