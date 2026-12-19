import { useEffect, useState } from 'react';
import { ArrowLeft, Shield } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { AlertBanner } from '../../components/common/AlertBanner';
import { LoadingScreen } from '../../components/common/LoadingScreen';
import { PatientDetails } from '../../components/patients/PatientDetails';
import { useAuth } from '../../hooks/useAuth';
import { fetchSchedulesForPatient } from '../../services/medicineScheduleService';
import { fetchMedicinesForPatient } from '../../services/medicineService';
import { getAuthorizedPatientDetailForFamily } from '../../services/patientService';

export function FamilyPatientDetailsPage() {
  const { patientId } = useParams();
  const { firebaseUser } = useAuth();

  const [detail, setDetail] = useState(null);
  const [medicines, setMedicines] = useState([]);
  const [schedules, setSchedules] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      if (!patientId || !firebaseUser) return;
      setLoading(true);
      setError('');
      try {
        const res = await getAuthorizedPatientDetailForFamily(patientId, firebaseUser.uid);
        if (!active) return;

        if (!res) {
          setError(
            'Access denied: you do not have an authorized family connection for this patient.'
          );
          setDetail(null);
        } else if (!res.patient) {
          setError(
            `Access is currently ${res.access?.accessStatus || 'unavailable'} for this patient.`
          );
          setDetail(null);
        } else {
          setDetail(res);
          const allowMeds = res.access?.permissions?.viewMedicines !== false;
          if (allowMeds) {
            const pid = res.patient.docId || res.patient.patientId;
            const [meds, schs] = await Promise.all([
              fetchMedicinesForPatient(pid).catch(() => []),
              fetchSchedulesForPatient(pid).catch(() => []),
            ]);
            if (active) {
              setMedicines(meds);
              setSchedules(schs);
            }
          } else if (active) {
            setMedicines([]);
            setSchedules([]);
          }
        }
      } catch (err) {
        if (!active) return;
        setError(
          err.code === 'permission-denied'
            ? 'Access denied: you are not authorized to view this patient record.'
            : err.message || 'Unable to load connected patient details.'
        );
        setDetail(null);
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [patientId, firebaseUser]);

  if (loading) {
    return <LoadingScreen message="Verifying authorized family access..." />;
  }

  return (
    <div className="container">
      <div className="flex-between mb-2">
        <Link to="/family/patients" className="btn btn-secondary btn-sm">
          <ArrowLeft size={16} />
          <span>Back to Connected Patients</span>
        </Link>
        <span className="badge badge-info">
          <Shield size={14} /> Read-Only Family View
        </span>
      </div>

      {error && (
        <div className="mb-2">
          <AlertBanner type="danger">{error}</AlertBanner>
        </div>
      )}

      {detail?.patient && (
        <PatientDetails
          patient={detail.patient}
          assignedPharmacist={detail.assignedPharmacist}
          accessInfo={detail.access}
          medicines={medicines}
          schedules={schedules}
        />
      )}
    </div>
  );
}
