import { useEffect, useRef, useState } from 'react';
import { Camera, Check, Copy, Save, ShieldCheck, Stethoscope, Users } from 'lucide-react';
import { AlertBanner } from '../../components/common/AlertBanner';
import { StatusBadge } from '../../components/common/StatusBadge';
import { useAuth } from '../../hooks/useAuth';
import { updateUserProfile, uploadProfilePicture } from '../../services/userService';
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

function formatTimestamp(ts) {
  if (!ts) return '—';
  if (typeof ts.toDate === 'function') return ts.toDate().toLocaleString();
  return new Date(ts).toLocaleString();
}

export function ProfilePage() {
  const { firebaseUser, userProfile, setUserProfile } = useAuth();
  const fileInputRef = useRef(null);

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
  const [copied, setCopied] = useState(false);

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
      setSuccess('Profile picture updated successfully.');
    } catch (err) {
      setError(err.message || 'Could not upload profile picture.');
    } finally {
      setUploadProgress(null);
    }
  };

  const handleCopyId = async () => {
    if (!firebaseUser?.uid) return;
    await navigator.clipboard.writeText(firebaseUser.uid);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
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
      setSuccess('Your profile and tag changes have been saved.');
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

  return (
    <div className="container">
      <div className="page-header">
        <div>
          <h1 className="page-title">Account Profile &amp; Editable Tag</h1>
          <p className="page-subtitle">
            Update your personal details and switch your Patient, Family Member, or Pharmacist
            display tag anytime.
          </p>
        </div>
        <div className="flex-row" style={{ gap: '0.5rem' }}>
          <span className="badge badge-info">
            Tag: {getProfileTagLabel(userProfile?.profileTag || userProfile?.role)}
          </span>
          <StatusBadge status={userProfile?.accountStatus || 'active'} />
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

      <div className="profile-layout">
        <aside className="card form-stack">
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              textAlign: 'center',
              gap: '0.75rem',
            }}
          >
            {userProfile?.profileImage ? (
              <img
                src={userProfile.profileImage}
                alt={userProfile.fullName}
                className="avatar"
                style={{ width: 96, height: 96 }}
              />
            ) : (
              <div className="avatar" style={{ width: 96, height: 96, fontSize: '2rem' }}>
                {initials}
              </div>
            )}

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
              disabled={uploadProgress !== null}
            >
              <Camera size={16} />
              <span>
                {uploadProgress !== null
                  ? `Uploading ${uploadProgress}%...`
                  : 'Update Profile Picture'}
              </span>
            </button>
          </div>

          <ul className="info-list">
            <li className="info-row">
              <span className="info-key">User ID</span>
              <span className="info-val">
                <span className="code-copy-row">
                  <span className="code-copy-value" title={firebaseUser?.uid}>
                    {firebaseUser?.uid}
                  </span>
                  <button type="button" className="btn btn-secondary btn-xs" onClick={handleCopyId}>
                    {copied ? <Check size={13} /> : <Copy size={13} />}
                    <span>{copied ? 'Copied' : 'Copy'}</span>
                  </button>
                </span>
              </span>
            </li>
            <li className="info-row">
              <span className="info-key">Email</span>
              <span className="info-val">{userProfile?.email || firebaseUser?.email}</span>
            </li>
            <li className="info-row">
              <span className="info-key">Email Status</span>
              <span className="info-val">
                <StatusBadge status={firebaseUser?.emailVerified ? 'verified' : 'unverified'} />
              </span>
            </li>
            <li className="info-row">
              <span className="info-key">Created Date</span>
              <span className="info-val">{formatTimestamp(userProfile?.createdAt)}</span>
            </li>
            <li className="info-row">
              <span className="info-key">Last Updated</span>
              <span className="info-val">{formatTimestamp(userProfile?.updatedAt)}</span>
            </li>
          </ul>
        </aside>

        <section className="card">
          <h2 style={{ margin: '0 0 1rem', fontSize: '1.2rem' }}>Edit Profile &amp; Tag</h2>

          <form className="form-stack" onSubmit={handleSubmit}>
            {/* Editable Profile Tag */}
            <div className="section-subcard form-stack">
              <div>
                <span className="form-label">Profile Tag (Editable Display Label)</span>
                <p className="text-muted text-sm" style={{ margin: '0.2rem 0 0' }}>
                  Tags are labels only — switching between Patient, Family Member, and Pharmacist
                  never restricts features or automatically changes anyone&apos;s permissions.
                </p>
              </div>
              <div className="tag-pill-group" role="radiogroup" aria-label="Profile Tag">
                {PROFILE_TAGS.map((tag) => {
                  const Icon = TAG_ICONS[tag.value];
                  const selected = form.profileTag === tag.value;
                  return (
                    <button
                      key={tag.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      className={`tag-pill-btn ${selected ? 'active' : ''}`}
                      onClick={() => setForm((prev) => ({ ...prev, profileTag: tag.value }))}
                    >
                      <Icon size={15} />
                      <span>{tag.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="form-grid-2">
              <div className="form-field">
                <label htmlFor="prof-fullName" className="form-label">
                  Full Name
                </label>
                <input
                  id="prof-fullName"
                  name="fullName"
                  type="text"
                  className="input"
                  value={form.fullName}
                  onChange={handleChange}
                  required
                />
              </div>

              <div className="form-field">
                <label htmlFor="prof-phoneNumber" className="form-label">
                  Phone Number
                </label>
                <input
                  id="prof-phoneNumber"
                  name="phoneNumber"
                  type="tel"
                  className="input"
                  value={form.phoneNumber}
                  onChange={handleChange}
                  required
                />
              </div>
            </div>

            <div className="form-grid-2">
              <div className="form-field">
                <label htmlFor="prof-dob" className="form-label">
                  Date of Birth (Optional)
                </label>
                <input
                  id="prof-dob"
                  name="dateOfBirth"
                  type="date"
                  className="input"
                  value={form.dateOfBirth}
                  onChange={handleChange}
                />
              </div>

              <div className="form-field">
                <label htmlFor="prof-emergency" className="form-label">
                  Emergency Contact (Optional)
                </label>
                <input
                  id="prof-emergency"
                  name="emergencyContact"
                  type="text"
                  className="input"
                  value={form.emergencyContact}
                  onChange={handleChange}
                  placeholder="Name & phone number"
                />
              </div>
            </div>

            <div className="form-field">
              <label htmlFor="prof-address" className="form-label">
                Residential Address (Optional)
              </label>
              <textarea
                id="prof-address"
                name="address"
                className="textarea"
                value={form.address}
                onChange={handleChange}
                placeholder="Residential address for emergency support"
              />
            </div>

            <div className="form-grid-2">
              <div className="form-field">
                <label htmlFor="prof-relationship" className="form-label">
                  Care Relationship Note (Optional)
                </label>
                <input
                  id="prof-relationship"
                  name="relationship"
                  type="text"
                  className="input"
                  value={form.relationship}
                  onChange={handleChange}
                  placeholder="e.g., Spouse, Daughter, Caregiver"
                />
              </div>

              <div className="form-field">
                <label htmlFor="prof-pharmacyName" className="form-label">
                  Pharmacy / Clinic Name (Optional)
                </label>
                <input
                  id="prof-pharmacyName"
                  name="pharmacyName"
                  type="text"
                  className="input"
                  value={form.pharmacyName}
                  onChange={handleChange}
                  placeholder="e.g., CarePlus Pharmacy"
                />
              </div>
            </div>

            {form.profileTag === 'pharmacist' && (
              <div className="section-subcard form-stack">
                <div className="form-label">Optional Pharmacy Display Details</div>
                <div className="form-grid-2">
                  <div className="form-field">
                    <label htmlFor="prof-license" className="form-label">
                      License / Registration Number
                    </label>
                    <input
                      id="prof-license"
                      name="licenseNumber"
                      type="text"
                      className="input"
                      value={form.licenseNumber}
                      onChange={handleChange}
                    />
                  </div>
                  <div className="form-field">
                    <label htmlFor="prof-spec" className="form-label">
                      Specialization
                    </label>
                    <input
                      id="prof-spec"
                      name="specialization"
                      type="text"
                      className="input"
                      value={form.specialization}
                      onChange={handleChange}
                    />
                  </div>
                </div>
                <div className="form-grid-2">
                  <div className="form-field">
                    <label htmlFor="prof-pharmPhone" className="form-label">
                      Pharmacy Phone
                    </label>
                    <input
                      id="prof-pharmPhone"
                      name="pharmacyPhone"
                      type="tel"
                      className="input"
                      value={form.pharmacyPhone}
                      onChange={handleChange}
                    />
                  </div>
                  <div className="form-field">
                    <label htmlFor="prof-pharmAddress" className="form-label">
                      Pharmacy Address
                    </label>
                    <input
                      id="prof-pharmAddress"
                      name="pharmacyAddress"
                      type="text"
                      className="input"
                      value={form.pharmacyAddress}
                      onChange={handleChange}
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="form-actions">
              <button type="submit" className="btn btn-primary" disabled={saving}>
                <Save size={17} />
                <span>{saving ? 'Saving changes...' : 'Save Profile Changes'}</span>
              </button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
}
