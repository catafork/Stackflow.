import { useEffect, useRef, useState } from 'react';
import { Camera, Save, UserPlus } from 'lucide-react';
import { AlertBanner } from '../common/AlertBanner';
import {
  GENDER_OPTIONS,
  parseLegacyEmergencyContact,
  validatePatientForm,
} from '../../utils/patientValidation';

function buildInitialState(initialPatient) {
  const ec = parseLegacyEmergencyContact(initialPatient?.emergencyContact);
  return {
    fullName: initialPatient?.fullName || '',
    dateOfBirth: initialPatient?.dateOfBirth || '',
    gender: initialPatient?.gender || '',
    phoneNumber: initialPatient?.phoneNumber || '',
    email: initialPatient?.email || '',
    address: initialPatient?.address || '',
    profileImage: initialPatient?.profileImage || '',
    emergencyContactName: ec.name,
    emergencyContactPhone: ec.phoneNumber,
    emergencyContactRelationship: ec.relationship,
    assignedPharmacistId: initialPatient?.assignedPharmacistId || '',
  };
}

export function PatientForm({
  initialPatient = null,
  onSubmit,
  onCancel = null,
  submitting = false,
  uploadProgress = null,
  serverError = '',
  submitLabel = null,
  showPharmacistSelector = false,
  pharmacists = [],
}) {
  const isEditing = Boolean(initialPatient);
  const fileInputRef = useRef(null);

  const [values, setValues] = useState(() => buildInitialState(initialPatient));
  const [fieldErrors, setFieldErrors] = useState({});
  const [photoFile, setPhotoFile] = useState(null);
  const [photoPreview, setPhotoPreview] = useState(initialPatient?.profileImage || '');
  const [photoError, setPhotoError] = useState('');

  useEffect(() => {
    setValues(buildInitialState(initialPatient));
    setPhotoFile(null);
    setPhotoPreview(initialPatient?.profileImage || '');
    setFieldErrors({});
    setPhotoError('');
  }, [initialPatient]);

  useEffect(() => {
    return () => {
      if (photoPreview && photoPreview.startsWith('blob:')) {
        URL.revokeObjectURL(photoPreview);
      }
    };
  }, [photoPreview]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setValues((prev) => ({ ...prev, [name]: value }));
    if (fieldErrors[name]) {
      setFieldErrors((prev) => ({ ...prev, [name]: '' }));
    }
  };

  const handlePhotoChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoError('');

    const allowed = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif'];
    if (!allowed.includes(file.type)) {
      setPhotoError('Please choose a valid image file (JPG, PNG, WebP, or GIF).');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setPhotoError('Image must be smaller than 5 MB.');
      return;
    }

    setPhotoFile(file);
    setPhotoPreview(URL.createObjectURL(file));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const errors = validatePatientForm(values, { requireEmergencyContact: true });
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    await onSubmit({
      formValues: values,
      photoFile,
      assignedPharmacistId: values.assignedPharmacistId || undefined,
    });
  };

  const initials = (values.fullName || 'P')
    .split(' ')
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <form className="form-stack" onSubmit={handleSubmit} noValidate>
      {serverError && <AlertBanner type="danger">{serverError}</AlertBanner>}
      {photoError && <AlertBanner type="danger">{photoError}</AlertBanner>}

      <div className="section-subcard flex-row" style={{ justifyContent: 'space-between' }}>
        <div className="flex-row">
          {photoPreview ? (
            <img src={photoPreview} alt="Patient preview" className="avatar" />
          ) : (
            <div className="avatar" aria-hidden="true">
              {initials}
            </div>
          )}
          <div>
            <strong>Patient Profile Picture</strong>
            <div className="text-muted text-sm">Optional · JPG, PNG, WebP up to 5 MB</div>
          </div>
        </div>

        <div>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            onChange={handlePhotoChange}
            style={{ display: 'none' }}
          />
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => fileInputRef.current?.click()}
            disabled={submitting}
          >
            <Camera size={16} />
            <span>
              {uploadProgress !== null
                ? `Uploading ${uploadProgress}%`
                : photoPreview
                  ? 'Change Photo'
                  : 'Upload Photo'}
            </span>
          </button>
        </div>
      </div>

      <h3 style={{ margin: '0.25rem 0 0', fontSize: '1.02rem' }}>Personal Information</h3>

      <div className="form-grid-2">
        <div className="form-field">
          <label htmlFor="pf-fullName" className="form-label">
            Full Name *
          </label>
          <input
            id="pf-fullName"
            name="fullName"
            type="text"
            className={`input ${fieldErrors.fullName ? 'input-error' : ''}`}
            value={values.fullName}
            onChange={handleChange}
            placeholder="e.g., Margaret Chen"
            required
          />
          {fieldErrors.fullName && <span className="field-error">{fieldErrors.fullName}</span>}
        </div>

        <div className="form-field">
          <label htmlFor="pf-dob" className="form-label">
            Date of Birth *
          </label>
          <input
            id="pf-dob"
            name="dateOfBirth"
            type="date"
            className={`input ${fieldErrors.dateOfBirth ? 'input-error' : ''}`}
            value={values.dateOfBirth}
            onChange={handleChange}
            required
          />
          {fieldErrors.dateOfBirth && (
            <span className="field-error">{fieldErrors.dateOfBirth}</span>
          )}
        </div>
      </div>

      <div className="form-grid-2">
        <div className="form-field">
          <label htmlFor="pf-gender" className="form-label">
            Gender (Optional)
          </label>
          <select
            id="pf-gender"
            name="gender"
            className="select"
            value={values.gender}
            onChange={handleChange}
          >
            {GENDER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="form-field">
          <label htmlFor="pf-phone" className="form-label">
            Phone Number *
          </label>
          <input
            id="pf-phone"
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

      <div className="form-field">
        <label htmlFor="pf-email" className="form-label">
          Email Address (Optional)
        </label>
        <input
          id="pf-email"
          name="email"
          type="email"
          className={`input ${fieldErrors.email ? 'input-error' : ''}`}
          value={values.email}
          onChange={handleChange}
          placeholder="patient@example.com"
        />
        {fieldErrors.email && <span className="field-error">{fieldErrors.email}</span>}
      </div>

      <div className="form-field">
        <label htmlFor="pf-address" className="form-label">
          Residential Address *
        </label>
        <textarea
          id="pf-address"
          name="address"
          className={`textarea ${fieldErrors.address ? 'input-error' : ''}`}
          value={values.address}
          onChange={handleChange}
          placeholder="Street address, apartment/unit, city, postal code"
          required
        />
        {fieldErrors.address && <span className="field-error">{fieldErrors.address}</span>}
      </div>

      {showPharmacistSelector && pharmacists.length > 0 && !isEditing && (
        <div className="form-field">
          <label htmlFor="pf-pharmacist" className="form-label">
            Assign Pharmacist
          </label>
          <select
            id="pf-pharmacist"
            name="assignedPharmacistId"
            className="select"
            value={values.assignedPharmacistId}
            onChange={handleChange}
          >
            <option value="">Select approved pharmacist</option>
            {pharmacists.map((ph) => (
              <option key={ph.userId} value={ph.userId}>
                {ph.fullName} — {ph.pharmacyName || 'Licensed Pharmacy'}
              </option>
            ))}
          </select>
        </div>
      )}

      <h3 style={{ margin: '0.25rem 0 0', fontSize: '1.02rem' }}>Emergency Contact Information</h3>

      <div className="form-grid-2">
        <div className="form-field">
          <label htmlFor="pf-ecName" className="form-label">
            Emergency Contact Name *
          </label>
          <input
            id="pf-ecName"
            name="emergencyContactName"
            type="text"
            className={`input ${fieldErrors.emergencyContactName ? 'input-error' : ''}`}
            value={values.emergencyContactName}
            onChange={handleChange}
            placeholder="e.g., David Chen"
            required
          />
          {fieldErrors.emergencyContactName && (
            <span className="field-error">{fieldErrors.emergencyContactName}</span>
          )}
        </div>

        <div className="form-field">
          <label htmlFor="pf-ecPhone" className="form-label">
            Emergency Contact Phone *
          </label>
          <input
            id="pf-ecPhone"
            name="emergencyContactPhone"
            type="tel"
            className={`input ${fieldErrors.emergencyContactPhone ? 'input-error' : ''}`}
            value={values.emergencyContactPhone}
            onChange={handleChange}
            placeholder="+1 555 876 5432"
            required
          />
          {fieldErrors.emergencyContactPhone && (
            <span className="field-error">{fieldErrors.emergencyContactPhone}</span>
          )}
        </div>
      </div>

      <div className="form-field">
        <label htmlFor="pf-ecRel" className="form-label">
          Relationship with Patient *
        </label>
        <input
          id="pf-ecRel"
          name="emergencyContactRelationship"
          type="text"
          className={`input ${fieldErrors.emergencyContactRelationship ? 'input-error' : ''}`}
          value={values.emergencyContactRelationship}
          onChange={handleChange}
          placeholder="e.g., Son, Daughter, Spouse, Caregiver"
          required
        />
        {fieldErrors.emergencyContactRelationship && (
          <span className="field-error">{fieldErrors.emergencyContactRelationship}</span>
        )}
      </div>

      <div className="form-actions">
        {onCancel && (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onCancel}
            disabled={submitting}
          >
            Cancel
          </button>
        )}
        <button type="submit" className="btn btn-primary" disabled={submitting}>
          {isEditing ? <Save size={17} /> : <UserPlus size={17} />}
          <span>
            {submitting
              ? isEditing
                ? 'Saving patient...'
                : 'Creating patient...'
              : submitLabel || (isEditing ? 'Save Patient Changes' : 'Register Patient')}
          </span>
        </button>
      </div>
    </form>
  );
}
