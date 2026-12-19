import { useEffect, useState } from 'react';
import { ArrowLeft, Shield } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { AlertBanner } from '../../components/common/AlertBanner';
import { LoadingScreen } from '../../components/common/LoadingScreen';
import { MedicineDetailsView } from '../../components/medicines/MedicineDetails';
import { useAuth } from '../../hooks/useAuth';
import { fetchSchedulesForMedicine } from '../../services/medicineScheduleService';
import { getMedicineById } from '../../services/medicineService';
import { getOrInitializeOwnPatientRecord } from '../../services/patientService';

export function PatientMedicineDetailsPage() {
  const { medicineId } = useParams();
  const { firebaseUser, userProfile } = useAuth();

  const [patient, setPatient] = useState(null);
  const [medicine, setMedicine] = useState(null);
  const [schedules, setSchedules] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    async function load() {
      if (!medicineId || !firebaseUser || !userProfile) return;
      setLoading(true);
      setError('');
      try {
        const [ownPatient, med] = await Promise.all([
          getOrInitializeOwnPatientRecord(firebaseUser.uid, userProfile),
          getMedicineById(medicineId),
        ]);
        if (!active) return;

        if (!med) {
          setError('Medicine record not found or you do not have permission to view it.');
          setMedicine(null);
          return;
        }

        const ownDocId = ownPatient?.docId || firebaseUser.uid;
        if (med.patientId !== ownDocId && med.patientId !== firebaseUser.uid) {
          setError('Access denied: you can only view your own medicine records.');
          setMedicine(null);
          return;
        }

        setPatient(ownPatient);
        setMedicine(med);

        const schList = await fetchSchedulesForMedicine(med.docId || med.medicineId).catch(
          () => []
        );
        if (active) setSchedules(schList);
      } catch (err) {
        if (!active) return;
        setError(
          err.code === 'permission-denied'
            ? 'Access denied: you are not authorized to view this medicine record.'
            : err.message || 'Unable to load medicine details.'
        );
        setMedicine(null);
      } finally {
        if (active) setLoading(false);
      }
    }

    load();
    return () => {
      active = false;
    };
  }, [medicineId, firebaseUser, userProfile]);

  if (loading) {
    return <LoadingScreen message="Loading medicine details..." />;
  }

  return (
    <div className="container">
      <div className="flex-between mb-2">
        <Link to="/patient/medicines" className="btn btn-secondary btn-sm">
          <ArrowLeft size={16} />
          <span>Back to My Medicines</span>
        </Link>
        <span className="badge badge-info">
          <Shield size={14} /> Read-Only Patient View
        </span>
      </div>

      {error && (
        <div className="mb-2">
          <AlertBanner type="danger">{error}</AlertBanner>
        </div>
      )}

      {medicine && (
        <MedicineDetailsView
          medicine={medicine}
          patient={patient}
          schedules={schedules}
          canManage={false}
        />
      )}
    </div>
  );
}
