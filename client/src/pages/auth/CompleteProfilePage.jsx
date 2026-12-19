import { useEffect, useState } from 'react';
import { CheckCircle2, ShieldCheck, Stethoscope, Users } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { AlertBanner } from '../../components/common/AlertBanner';
import { LoadingScreen } from '../../components/common/LoadingScreen';
import { useAuth } from '../../hooks/useAuth';
import { completeGoogleOnboarding, logoutUser } from '../../services/authService';
import { getFriendlyAuthError } from '../../utils/authErrors';
import {
  getDashboardPathForUser,
  PROFILE_TAGS,
  validateRegistrationForm,
} from '../../utils/validation';

const TAG_ICONS = {
  patient: ShieldCheck,
  family_member: Users,
  pharmacist: Stethoscope,
};

export function CompleteProfilePage() {
  const { firebaseUser, userProfile, loading, hydrateAuthState } = useAuth();
  const navigate = useNavigate();

  const [values, setValues] = useState({
    fullName: '',
    phoneNumber: '',
    profileTag: 'patient',
    role: 'patient',
    dateOfBirth: '',
    emergencyContact: '',
    relationship: '',
    pharmacyName: '',
    specialization: '',
  });
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (firebaseUser) {
      setValues((prev) => ({
        ...prev,
        fullName: prev.fullName || firebaseUser.displayName || '',
      }));
    }
  }, [firebaseUser]);

  useEffect(() => {
    if (!loading && !firebaseUser) {
      navigate('/login', { replace: true });
    } else if (!loading && firebaseUser && userProfile) {
      navigate(getDashboardPathForUser(firebaseUser, userProfile), { replace: true });
    }
  }, [loading, firebaseUser, userProfile, navigate]);

  if (loading || !firebaseUser) {
    return <LoadingScreen />;
  }

  const handleChange = (e) => {
    const { name, value } = e.target;
    setValues((prev) => ({ ...prev, [name]: value }));
    if (fieldErrors[name]) {
      setFieldErrors((prev) => ({ ...prev, [name]: '' }));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const errors = validateRegistrationForm(values, { requirePassword: false });
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setSubmitting(true);
    try {
      const profile = await completeGoogleOnboarding(firebaseUser, values);
      hydrateAuthState(firebaseUser, profile);
      navigate(getDashboardPathForUser(firebaseUser, profile), { replace: true });
    } catch (err) {
      setError(getFriendlyAuthError(err, 'Could not complete your profile setup.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async () => {
    await logoutUser();
    navigate('/login', { replace: true });
  };

  return (
    <div className="page-center">
      <div className="card auth-card-wide">
        <div className="card-header">
          <h1 className="card-title">Complete your Medi Reminder profile</h1>
          <p className="card-subtitle">
            Signed in as <strong>{firebaseUser.email}</strong>. Pick an editable profile tag and add
            your contact number to get started.
          </p>
        </div>

        <form className="form-stack" onSubmit={handleSubmit} noValidate>
          {error && <AlertBanner type="danger">{error}</AlertBanner>}

          <div className="form-field">
            <span className="form-label">Choose Your Profile Tag (Editable Anytime)</span>
            <span className="field-hint" style={{ marginBottom: '0.35rem' }}>
              Profile tags are display labels only — all users have equal permissions.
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
                    onClick={() =>
                      setValues((prev) => ({ ...prev, profileTag: item.value, role: item.value }))
                    }
                  >
                    <Icon size={20} />
                    <span className="role-option-title">{item.label}</span>
                    <span className="role-option-desc">{item.description}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="form-grid-2">
            <div className="form-field">
              <label htmlFor="onboard-name" className="form-label">
                Full Name
              </label>
              <input
                id="onboard-name"
                name="fullName"
                type="text"
                className={`input ${fieldErrors.fullName ? 'input-error' : ''}`}
                value={values.fullName}
                onChange={handleChange}
                required
              />
              {fieldErrors.fullName && <span className="field-error">{fieldErrors.fullName}</span>}
            </div>

            <div className="form-field">
              <label htmlFor="onboard-phone" className="form-label">
                Phone Number
              </label>
              <input
                id="onboard-phone"
                name="phoneNumber"
                type="tel"
                className={`input ${fieldErrors.phoneNumber ? 'input-error' : ''}`}
                value={values.phoneNumber}
                onChange={handleChange}
                placeholder="+1 555 234 5678"
                required
              />
              {fieldErrors.phoneNumber && (
                <span className="field-error">{fieldErrors.phoneNumber}</span>
              )}
            </div>
          </div>

          <div className="form-grid-2">
            <div className="form-field">
              <label htmlFor="onboard-dob" className="form-label">
                Date of Birth (Optional)
              </label>
              <input
                id="onboard-dob"
                name="dateOfBirth"
                type="date"
                className="input"
                value={values.dateOfBirth}
                onChange={handleChange}
              />
            </div>
            <div className="form-field">
              <label htmlFor="onboard-emergency" className="form-label">
                Emergency Contact (Optional)
              </label>
              <input
                id="onboard-emergency"
                name="emergencyContact"
                type="text"
                className="input"
                value={values.emergencyContact}
                onChange={handleChange}
                placeholder="Name & phone number"
              />
            </div>
          </div>

          {values.profileTag === 'pharmacist' && (
            <div className="form-grid-2">
              <div className="form-field">
                <label htmlFor="onboard-pharmacy" className="form-label">
                  Pharmacy Name (Optional)
                </label>
                <input
                  id="onboard-pharmacy"
                  name="pharmacyName"
                  type="text"
                  className="input"
                  value={values.pharmacyName}
                  onChange={handleChange}
                />
              </div>
              <div className="form-field">
                <label htmlFor="onboard-spec" className="form-label">
                  Specialization (Optional)
                </label>
                <input
                  id="onboard-spec"
                  name="specialization"
                  type="text"
                  className="input"
                  value={values.specialization}
                  onChange={handleChange}
                />
              </div>
            </div>
          )}

          <div className="form-actions">
            <button type="button" className="btn btn-secondary" onClick={handleCancel}>
              Cancel &amp; Sign Out
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              <CheckCircle2 size={18} />
              <span>{submitting ? 'Saving profile...' : 'Save & Continue'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
