import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Building2,
  Camera,
  Check,
  Copy,
  Lock,
  Save,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { AlertBanner } from '../../components/common/AlertBanner';
import { LoadingScreen } from '../../components/common/LoadingScreen';
import { StatusBadge } from '../../components/common/StatusBadge';
import { useAuth } from '../../hooks/useAuth';
import {
  getOrInitializeOwnPatientRecord,
  getPatientAccessForPatient,
  getPharmacistSummary,
  updateOwnPatientProfile,
  updatePatientAccessPermissions,
} from '../../services/patientService';
import {
  formatDateValue,
  GENDER_OPTIONS,
  parseLegacyEmergencyContact,
  validatePatientForm,
} from '../../utils/patientValidation';

export function PatientProfile() {
  const { firebaseUser, userProfile, setUserProfile } = useAuth();
  const fileInputRef = useRef(null);

  const [patientRecord, setPatientRecord] = useState(null);
  const [assignedPharmacist, setAssignedPharmacist] = useState(null);
  const [familyAccessList, setFamilyAccessList] = useState([]);

  const [values, setValues] = useState({
    fullName: '',
    dateOfBirth: '',
    gender: '',
    phoneNumber: '',
    email: '',
    address: '',
    emergencyContactName: '',
    emergencyContactPhone: '',
    emergencyContactRelationship: '',
  });
  const [fieldErrors, setFieldErrors] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [updatingAccessId, setUpdatingAccessId] = useState('');

  const loadPatientData = useCallback(async () => {
    if (!firebaseUser || !userProfile) return;
    setLoading(true);
    setError('');
    try {
      const record = await getOrInitializeOwnPatientRecord(firebaseUser.uid, userProfile);
      setPatientRecord(record);

      if (record) {
        const ec = parseLegacyEmergencyContact(record.emergencyContact);
        setValues({
          fullName: record.fullName || userProfile.fullName || '',
          dateOfBirth: record.dateOfBirth || '',
          gender: record.gender || '',
          phoneNumber: record.phoneNumber || userProfile.phoneNumber || '',
          email: record.email || firebaseUser.email || '',
          address: record.address || '',
          emergencyContactName: ec.name,
          emergencyContactPhone: ec.phoneNumber,
          emergencyContactRelationship: ec.relationship,
        });

        const [pharm, accessList] = await Promise.all([
          record.assignedPharmacistId
            ? getPharmacistSummary(record.assignedPharmacistId).catch(() => null)
            : Promise.resolve(null),
          getPatientAccessForPatient(firebaseUser.uid).catch(() => []),
        ]);
        setAssignedPharmacist(pharm);
        setFamilyAccessList(accessList);
      }
    } catch (err) {
      setError(err.message || 'Unable to load your patient profile.');
    } finally {
      setLoading(false);
    }
  }, [firebaseUser, userProfile]);

  useEffect(() => {
    loadPatientData();
  }, [loadPatientData]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setValues((prev) => ({ ...prev, [name]: value }));
    if (fieldErrors[name]) {
      setFieldErrors((prev) => ({ ...prev, [name]: '' }));
    }
  };

  const handlePhotoUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file || !patientRecord) return;
    setError('');
    setSuccess('');
    setUploadProgress(0);
    try {
      const updated = await updateOwnPatientProfile({
        uid: firebaseUser.uid,
        patientDocId: patientRecord.docId,
        updates: {},
        photoFile: file,
        onUploadProgress: setUploadProgress,
      });
      setPatientRecord(updated);
      if (updated?.profileImage) {
        setUserProfile((prev) =>
          prev ? { ...prev, profileImage: updated.profileImage, updatedAt: new Date() } : prev
        );
      }
      setSuccess('Profile picture updated successfully.');
    } catch (err) {
      setError(err.message || 'Failed to upload profile picture.');
    } finally {
      setUploadProgress(null);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!patientRecord) return;
    setError('');
    setSuccess('');

    const errors = validatePatientForm(values, { requireEmergencyContact: false });
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setSaving(true);
    try {
      const updated = await updateOwnPatientProfile({
        uid: firebaseUser.uid,
        patientDocId: patientRecord.docId,
        updates: {
          fullName: values.fullName.trim(),
          dateOfBirth: values.dateOfBirth,
          gender: values.gender,
          phoneNumber: values.phoneNumber.trim(),
          address: values.address.trim(),
          emergencyContact: {
            name: values.emergencyContactName.trim(),
            phoneNumber: values.emergencyContactPhone.trim(),
            relationship: values.emergencyContactRelationship.trim(),
          },
        },
      });
      setPatientRecord(updated);
      setUserProfile((prev) =>
        prev
          ? {
              ...prev,
              fullName: updated.fullName ?? prev.fullName,
              phoneNumber: updated.phoneNumber ?? prev.phoneNumber,
              dateOfBirth: updated.dateOfBirth ?? prev.dateOfBirth,
              address: updated.address ?? prev.address,
              updatedAt: new Date(),
            }
          : prev
      );
      setSuccess('Your permitted personal details have been saved.');
    } catch (err) {
      setError(err.message || 'Could not save patient profile changes.');
    } finally {
      setSaving(false);
    }
  };

  const handleCopyPatientId = async () => {
    if (!patientRecord?.patientId) return;
    await navigator.clipboard.writeText(patientRecord.patientId);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleTogglePermission = async (accessItem, permKey) => {
    setUpdatingAccessId(accessItem.id);
    setError('');
    try {
      const nextPerms = {
        viewBasicInfo: true,
        viewEmergencyContact: accessItem.permissions?.viewEmergencyContact !== false,
        viewAssignedPharmacist: accessItem.permissions?.viewAssignedPharmacist !== false,
        viewMedicines: accessItem.permissions?.viewMedicines !== false,
        [permKey]: !(accessItem.permissions?.[permKey] !== false),
      };
      await updatePatientAccessPermissions(accessItem.id, { permissions: nextPerms });
      setFamilyAccessList((prev) =>
        prev.map((a) => (a.id === accessItem.id ? { ...a, permissions: nextPerms } : a))
      );
      setSuccess('Updated family visibility permissions.');
    } catch (err) {
      setError(err.message || 'Could not update family access permissions.');
    } finally {
      setUpdatingAccessId('');
    }
  };

  if (loading) {
    return <LoadingScreen message="Loading your Medi Reminder patient profile..." />;
  }

  const initials = (values.fullName || 'P')
    .split(' ')
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="container">
      <div className="flex-between mb-2">
        <div>
          <h1 style={{ margin: 0, fontSize: '1.6rem' }}>My Patient Health Profile</h1>
          <p className="text-muted text-sm" style={{ margin: '0.2rem 0 0' }}>
            View your clinical identifiers, assigned pharmacist, and edit your permitted personal
            information
          </p>
        </div>
        <div className="flex-row" style={{ gap: '0.5rem' }}>
          <StatusBadge status="patient" />
          <StatusBadge status={patientRecord?.status || 'active'} />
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
        {/* Left column: Locked admin fields + Assigned Pharmacist */}
        <div className="form-stack">
          <section className="card form-stack">
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                textAlign: 'center',
                gap: '0.75rem',
              }}
            >
              {patientRecord?.profileImage ? (
                <img
                  src={patientRecord.profileImage}
                  alt={values.fullName}
                  className="avatar"
                  style={{ width: 92, height: 92 }}
                />
              ) : (
                <div className="avatar" style={{ width: 92, height: 92, fontSize: '1.9rem' }}>
                  {initials}
                </div>
              )}

              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                onChange={handlePhotoUpload}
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

            <div className="form-field">
              <span className="form-label flex-row" style={{ gap: '0.35rem' }}>
                <Lock size={14} /> Patient ID (Read-Only)
              </span>
              <div className="readonly-field">
                <code>{patientRecord?.patientId || '—'}</code>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleCopyPatientId}
                >
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>

            <div className="form-field">
              <span className="form-label flex-row" style={{ gap: '0.35rem' }}>
                <Lock size={14} /> Administrative Status (Managed by Pharmacist)
              </span>
              <div className="readonly-field">
                <StatusBadge status={patientRecord?.status || 'active'} />
                <span className="text-muted text-sm">
                  Created {formatDateValue(patientRecord?.createdAt)}
                </span>
              </div>
            </div>
          </section>

          <section className="card">
            <div className="flex-row mb-2">
              <Building2 size={20} color="var(--primary)" />
              <h2 style={{ margin: 0, fontSize: '1.1rem' }}>Assigned Pharmacist</h2>
            </div>

            {assignedPharmacist ? (
              <ul className="info-list">
                <li className="info-row">
                  <span className="info-key">Pharmacist</span>
                  <span className="info-val">{assignedPharmacist.fullName}</span>
                </li>
                <li className="info-row">
                  <span className="info-key">Pharmacy</span>
                  <span className="info-val">{assignedPharmacist.pharmacyName}</span>
                </li>
                <li className="info-row">
                  <span className="info-key">Phone</span>
                  <span className="info-val">{assignedPharmacist.phoneNumber || '—'}</span>
                </li>
                <li className="info-row">
                  <span className="info-key">Email</span>
                  <span className="info-val">{assignedPharmacist.email || '—'}</span>
                </li>
              </ul>
            ) : (
              <div className="section-subcard text-muted text-sm">
                No pharmacist is assigned to your profile yet. Pharmacists or administrators assign
                care providers through an authorized workflow.
              </div>
            )}
          </section>

          <section className="card">
            <div className="flex-row mb-1">
              <Users size={20} color="var(--primary)" />
              <h2 style={{ margin: 0, fontSize: '1.1rem' }}>Family Access Permissions</h2>
            </div>
            <p className="text-muted text-sm">
              Control what authorized connected family members can see in your patient profile.
            </p>

            {familyAccessList.filter((a) => ['active', 'approved'].includes(a.accessStatus))
              .length === 0 ? (
              <div className="section-subcard text-muted text-sm">
                No active family access grants yet. Approve family members via Care Invite Codes on
                your Patient Dashboard.
              </div>
            ) : (
              <div className="form-stack">
                {familyAccessList
                  .filter((a) => ['active', 'approved'].includes(a.accessStatus))
                  .map((access) => (
                    <div key={access.id} className="section-subcard form-stack" style={{ gap: '0.5rem' }}>
                      <div className="flex-between">
                        <div>
                          <strong>{access.familyName || access.familyMemberId}</strong>
                          <div className="text-muted text-sm">
                            {access.relationship || 'Family Member'}
                          </div>
                        </div>
                        <StatusBadge status={access.accessStatus} />
                      </div>

                      <label className="checkbox-label text-sm">
                        <input
                          type="checkbox"
                          checked={access.permissions?.viewEmergencyContact !== false}
                          disabled={updatingAccessId === access.id}
                          onChange={() => handleTogglePermission(access, 'viewEmergencyContact')}
                        />
                        <span>Allow viewing Emergency Contact</span>
                      </label>

                      <label className="checkbox-label text-sm">
                        <input
                          type="checkbox"
                          checked={access.permissions?.viewAssignedPharmacist !== false}
                          disabled={updatingAccessId === access.id}
                          onChange={() => handleTogglePermission(access, 'viewAssignedPharmacist')}
                        />
                        <span>Allow viewing Assigned Pharmacist</span>
                      </label>

                      <label className="checkbox-label text-sm">
                        <input
                          type="checkbox"
                          checked={access.permissions?.viewMedicines !== false}
                          disabled={updatingAccessId === access.id}
                          onChange={() => handleTogglePermission(access, 'viewMedicines')}
                        />
                        <span>Allow viewing Medicines &amp; Schedules</span>
                      </label>
                    </div>
                  ))}
              </div>
            )}
          </section>
        </div>

        {/* Right column: Permitted Personal Details Form */}
        <section className="card">
          <div className="flex-between mb-2">
            <h2 style={{ margin: 0, fontSize: '1.2rem' }}>Edit Permitted Personal Details</h2>
            <span className="badge badge-info">
              <ShieldCheck size={14} /> Field-Level Protected
            </span>
          </div>

          <form className="form-stack" onSubmit={handleSubmit} noValidate>
            <div className="form-grid-2">
              <div className="form-field">
                <label htmlFor="pp-fullName" className="form-label">
                  Full Name *
                </label>
                <input
                  id="pp-fullName"
                  name="fullName"
                  type="text"
                  className={`input ${fieldErrors.fullName ? 'input-error' : ''}`}
                  value={values.fullName}
                  onChange={handleChange}
                  required
                />
                {fieldErrors.fullName && (
                  <span className="field-error">{fieldErrors.fullName}</span>
                )}
              </div>

              <div className="form-field">
                <label htmlFor="pp-dob" className="form-label">
                  Date of Birth *
                </label>
                <input
                  id="pp-dob"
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
                <label htmlFor="pp-gender" className="form-label">
                  Gender (Optional)
                </label>
                <select
                  id="pp-gender"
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
                <label htmlFor="pp-phone" className="form-label">
                  Phone Number *
                </label>
                <input
                  id="pp-phone"
                  name="phoneNumber"
                  type="tel"
                  className={`input ${fieldErrors.phoneNumber ? 'input-error' : ''}`}
                  value={values.phoneNumber}
                  onChange={handleChange}
                  required
                />
                {fieldErrors.phoneNumber && (
                  <span className="field-error">{fieldErrors.phoneNumber}</span>
                )}
              </div>
            </div>

            <div className="form-field">
              <label htmlFor="pp-address" className="form-label">
                Residential Address *
              </label>
              <textarea
                id="pp-address"
                name="address"
                className={`textarea ${fieldErrors.address ? 'input-error' : ''}`}
                value={values.address}
                onChange={handleChange}
                placeholder="Street address, apartment, city, postal code"
                required
              />
              {fieldErrors.address && <span className="field-error">{fieldErrors.address}</span>}
            </div>

            <h3 style={{ margin: '0.25rem 0 0', fontSize: '1.02rem' }}>Emergency Contact</h3>

            <div className="form-grid-2">
              <div className="form-field">
                <label htmlFor="pp-ecName" className="form-label">
                  Contact Name
                </label>
                <input
                  id="pp-ecName"
                  name="emergencyContactName"
                  type="text"
                  className={`input ${fieldErrors.emergencyContactName ? 'input-error' : ''}`}
                  value={values.emergencyContactName}
                  onChange={handleChange}
                  placeholder="Full name"
                />
                {fieldErrors.emergencyContactName && (
                  <span className="field-error">{fieldErrors.emergencyContactName}</span>
                )}
              </div>

              <div className="form-field">
                <label htmlFor="pp-ecPhone" className="form-label">
                  Contact Phone Number
                </label>
                <input
                  id="pp-ecPhone"
                  name="emergencyContactPhone"
                  type="tel"
                  className={`input ${fieldErrors.emergencyContactPhone ? 'input-error' : ''}`}
                  value={values.emergencyContactPhone}
                  onChange={handleChange}
                  placeholder="+1 555 234 5678"
                />
                {fieldErrors.emergencyContactPhone && (
                  <span className="field-error">{fieldErrors.emergencyContactPhone}</span>
                )}
              </div>
            </div>

            <div className="form-field">
              <label htmlFor="pp-ecRel" className="form-label">
                Relationship
              </label>
              <input
                id="pp-ecRel"
                name="emergencyContactRelationship"
                type="text"
                className={`input ${fieldErrors.emergencyContactRelationship ? 'input-error' : ''}`}
                value={values.emergencyContactRelationship}
                onChange={handleChange}
                placeholder="e.g., Spouse, Daughter, Son, Caregiver"
              />
              {fieldErrors.emergencyContactRelationship && (
                <span className="field-error">{fieldErrors.emergencyContactRelationship}</span>
              )}
            </div>

            <div className="form-actions">
              <button type="submit" className="btn btn-primary" disabled={saving}>
                <Save size={17} />
                <span>{saving ? 'Saving profile...' : 'Save Personal Details'}</span>
              </button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
}
