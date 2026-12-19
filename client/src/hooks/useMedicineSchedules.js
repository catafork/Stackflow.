import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  createMedicineSchedule,
  fetchSchedulesForMedicine,
  fetchSchedulesForOwners,
  fetchSchedulesForPatient,
  updateMedicineSchedule,
  updateScheduleStatus,
} from '../services/medicineScheduleService';
import { useAuth } from './useAuth';

/**
 * Equal medicine schedule hook for all verified users — no role restrictions.
 */
export function useMedicineSchedules({ medicineId = null, patientId = null, ownerIds = null } = {}) {
  const { firebaseUser } = useAuth();

  const [schedules, setSchedules] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const ownerIdsKey = useMemo(() => {
    if (patientId) return patientId;
    if (Array.isArray(ownerIds)) return [...new Set(ownerIds.filter(Boolean))].sort().join(',');
    return firebaseUser?.uid || '';
  }, [patientId, ownerIds, firebaseUser?.uid]);

  const loadSchedules = useCallback(async () => {
    if (!firebaseUser) {
      setSchedules([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError('');
    try {
      if (medicineId) {
        setSchedules(await fetchSchedulesForMedicine(medicineId));
      } else if (ownerIdsKey) {
        const ids = ownerIdsKey.split(',').filter(Boolean);
        const list =
          ids.length === 1
            ? await fetchSchedulesForPatient(ids[0])
            : await fetchSchedulesForOwners(ids);
        setSchedules(list);
      } else {
        setSchedules([]);
      }
    } catch (err) {
      setError(err.message || 'Unable to load medicine schedules.');
    } finally {
      setLoading(false);
    }
  }, [firebaseUser, medicineId, ownerIdsKey]);

  useEffect(() => {
    loadSchedules();
  }, [loadSchedules]);

  const addSchedule = useCallback(
    async ({ medicine, formValues }) => {
      const created = await createMedicineSchedule({
        medicine,
        formValues,
        existingSchedules: schedules.filter(
          (s) => s.medicineId === (medicine.docId || medicine.medicineId)
        ),
        createdBy: firebaseUser.uid,
      });
      setSchedules((prev) => [...prev, created]);
      return created;
    },
    [firebaseUser, schedules]
  );

  const editSchedule = useCallback(
    async ({ existingSchedule, medicine, formValues }) => {
      const updated = await updateMedicineSchedule({
        existingSchedule,
        medicine,
        formValues,
        existingSchedules: schedules.filter((s) => s.medicineId === existingSchedule.medicineId),
        updatedBy: firebaseUser.uid,
      });
      const id = updated.docId || updated.scheduleId;
      setSchedules((prev) => prev.map((s) => ((s.docId || s.scheduleId) === id ? updated : s)));
      return updated;
    },
    [firebaseUser, schedules]
  );

  const changeScheduleStatus = useCallback(
    async ({ existingSchedule, medicineName, status }) => {
      const updated = await updateScheduleStatus({
        existingSchedule,
        medicineName,
        status,
        updatedBy: firebaseUser.uid,
      });
      const id = updated.docId || updated.scheduleId;
      setSchedules((prev) => prev.map((s) => ((s.docId || s.scheduleId) === id ? updated : s)));
      return updated;
    },
    [firebaseUser]
  );

  return {
    schedules,
    loading,
    error,
    refresh: loadSchedules,
    addSchedule,
    editSchedule,
    changeScheduleStatus,
  };
}
