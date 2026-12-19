import { useMemo, useState } from 'react';
import { ArrowLeft, CalendarClock, Sparkles } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertBanner } from '../../components/common/AlertBanner';
import { AiMedicineEntryPanel } from '../../components/medicines/AiMedicineEntryPanel';
import { MedicineForm } from '../../components/medicines/MedicineForm';
import { MedicineScheduleForm } from '../../components/medicines/MedicineScheduleForm';
import { useAuth } from '../../hooks/useAuth';
import { useConnections } from '../../hooks/useConnections';
import { createMedicineSchedule } from '../../services/medicineScheduleService';
import { createMedicineRecord } from '../../services/medicineService';
import { buildMutualFamilyMembers } from '../../utils/familyConnections';

export function AddMedicinePage() {
  const [searchParams] = useSearchParams();
  const { firebaseUser, userProfile } = useAuth();
  const { activeIncoming, activeOutgoing } = useConnections();
  const navigate = useNavigate();

  // Editable targets: self + EVERY connected family member (both incoming & outgoing) with editMedicines
  const editableProfiles = useMemo(() => {
    const list = [
      {
        id: firebaseUser?.uid || '',
        docId: firebaseUser?.uid || '',
        patientId: firebaseUser?.uid || '',
        fullName: userProfile?.fullName || firebaseUser?.displayName || 'My Profile',
        isSelf: true,
        canManagePrescriptions: true,
      },
    ];

    const familyMembers = buildMutualFamilyMembers({
      activeIncoming,
      activeOutgoing,
      currentUid: firebaseUser?.uid || '',
    });

    for (const member of familyMembers) {
      if (!member.canEditMedicines) continue;
      list.push({
        id: member.uid,
        docId: member.uid,
        patientId: member.uid,
        fullName: member.name,
        isSelf: false,
        canManagePrescriptions: member.canManagePrescriptions,
      });
    }
    return list;
  }, [firebaseUser, userProfile, activeIncoming, activeOutgoing]);

  const requestedOwner = searchParams.get('ownerId') || searchParams.get('patientId') || '';
  const initialOwnerId = editableProfiles.some((p) => p.id === requestedOwner)
    ? requestedOwner
    : firebaseUser?.uid || '';

  const [selectedOwnerId, setSelectedOwnerId] = useState(initialOwnerId);
  const [showAiEntry, setShowAiEntry] = useState(false);
  const [aiPrefill, setAiPrefill] = useState(null);
  const [createdMedicine, setCreatedMedicine] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const selectedTarget =
    editableProfiles.find((p) => p.id === selectedOwnerId) || editableProfiles[0];

  const handleCreateMedicine = async (formValues) => {
    setError('');
    setNotice('');
    setSubmitting(true);
    try {
      const targetId = formValues.patientId || firebaseUser.uid;
      const target = editableProfiles.find((p) => p.id === targetId);
      if (!target) {
        throw new Error('You do not have Edit Medicine Records permission for that account.');
      }

      setSelectedOwnerId(targetId);
      const created = await createMedicineRecord({
        formValues: { ...formValues, patientId: targetId },
        pharmacistId: firebaseUser.uid,
        createdBy: firebaseUser.uid,
        canManagePrescriptions: target.canManagePrescriptions,
      });

      if (formValues.administrationTimes?.length > 0) {
        await createMedicineSchedule({
          medicine: created,
          formValues: {
            frequency: formValues.frequency,
            customFrequency: formValues.customFrequency,
            scheduledTimes: formValues.administrationTimes,
            daysOfWeek: [],
            startDate: formValues.startDate,
            endDate: formValues.endDate,
            dosageInstructions: formValues.dosageInstructions,
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
            instructions: formValues.specialInstructions,
            requiresPharmacistReview: formValues.requiresPharmacistReview,
          },
          existingSchedules: [],
          createdBy: firebaseUser.uid,
        });
      }

      setCreatedMedicine(created);
      setNotice(
        `Medicine ${created.medicineName} (${created.medicineId}) saved! You can add another reminder schedule below or open the Medicine Details page.`
      );
    } catch (err) {
      setError(err.message || 'Unable to save medicine record.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateSchedule = async (scheduleValues) => {
    if (!createdMedicine) return;
    setError('');
    setSubmitting(true);
    try {
      await createMedicineSchedule({
        medicine: createdMedicine,
        formValues: scheduleValues,
        existingSchedules: [],
        createdBy: firebaseUser.uid,
      });
      navigate(`/medicines/${createdMedicine.docId || createdMedicine.medicineId}`, {
        replace: true,
      });
    } catch (err) {
      setError(err.message || 'Unable to create medicine schedule.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="container">
      <div className="mb-2">
        <Link to="/medicines" className="btn btn-secondary btn-sm">
          <ArrowLeft size={16} />
          <span>Back to Medicines</span>
        </Link>
      </div>

      {notice && (
        <div className="mb-2">
          <AlertBanner type="success">{notice}</AlertBanner>
        </div>
      )}

      {!createdMedicine ? (
        <div className="card form-stack">
          <div className="flex-between" style={{ flexWrap: 'wrap', gap: '0.75rem' }}>
            <div className="card-header" style={{ marginBottom: 0 }}>
              <h1 className="card-title">Add Medicine Record</h1>
              <p className="card-subtitle">
                Add a medicine manually or scan a medicine package/prescription with Google Gemini
                AI.
              </p>
            </div>
            <button
              type="button"
              className={`btn ${showAiEntry ? 'btn-secondary' : 'btn-primary'} btn-sm`}
              onClick={() => setShowAiEntry((v) => !v)}
            >
              <Sparkles size={16} />
              <span>{showAiEntry ? 'Hide AI Scanner' : 'Add Medicine Using AI'}</span>
            </button>
          </div>

          {showAiEntry && (
            <AiMedicineEntryPanel
              ownerId={selectedOwnerId}
              onUseExtracted={(prefill) => {
                setAiPrefill(prefill);
                setShowAiEntry(false);
                setNotice(
                  'Extracted details loaded into the form below. Please verify every field before saving.'
                );
              }}
              onCancelExtraction={() => {
                setAiPrefill(null);
                setShowAiEntry(false);
              }}
            />
          )}

          <MedicineForm
            patients={editableProfiles.length > 1 ? editableProfiles : []}
            aiPrefill={aiPrefill}
            preselectedPatientId={initialOwnerId}
            fixedOwnerLabel={selectedTarget?.fullName || 'My Profile'}
            canManagePrescriptions={Boolean(selectedTarget?.canManagePrescriptions)}
            onSubmit={handleCreateMedicine}
            onCancel={() => navigate('/medicines')}
            submitting={submitting}
            serverError={error}
          />
        </div>
      ) : (
        <div className="card form-stack">
          <div className="flex-between">
            <div className="flex-row">
              <CalendarClock size={22} color="var(--primary)" />
              <div>
                <h1 className="card-title" style={{ margin: 0 }}>
                  Configure Schedule for {createdMedicine.medicineName}
                </h1>
                <p className="card-subtitle">
                  Step 2 (Optional): Set prescribed daily times within the treatment period.
                </p>
              </div>
            </div>

            <Link
              to={`/medicines/${createdMedicine.docId || createdMedicine.medicineId}`}
              className="btn btn-secondary btn-sm"
            >
              Skip &amp; View Medicine
            </Link>
          </div>

          <MedicineScheduleForm
            medicine={createdMedicine}
            onSubmit={handleCreateSchedule}
            onCancel={() =>
              navigate(`/medicines/${createdMedicine.docId || createdMedicine.medicineId}`)
            }
            submitting={submitting}
            serverError={error}
          />
        </div>
      )}
    </div>
  );
}
