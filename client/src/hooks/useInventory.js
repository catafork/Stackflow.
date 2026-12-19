import { useEffect, useMemo, useState } from 'react';
import {
  subscribeToInventoryAdjustments,
  subscribeToRefillHistory,
  subscribeToUserInventory,
} from '../services/inventoryService';
import { subscribeToPatientMedicines } from '../services/medicineService';
import { subscribeToPatientSchedules } from '../services/medicineScheduleService';
import { getBrowserTimezone } from '../utils/medicineValidation';
import {
  computeInventoryProjection,
  summarizeRefillPortfolio,
} from '../utils/refillEngine';
import { getTodayIsoInTimezone } from '../utils/reminderEngine';

/**
 * Live hook combining existing medicines, active schedules, inventory quantities,
 * refill transactions, and adjustment history for an authorized user profile.
 * Recalculates remaining supply & run-out estimates live whenever schedules or quantities change.
 */
export function useInventory({
  targetUserId,
  canView = true,
  timezone = null,
}) {
  const [medicines, setMedicines] = useState([]);
  const [schedules, setSchedules] = useState([]);
  const [inventoryRecords, setInventoryRecords] = useState([]);
  const [refillHistory, setRefillHistory] = useState([]);
  const [adjustments, setAdjustments] = useState([]);
  const [loading, setLoading] = useState(Boolean(targetUserId && canView));
  const [error, setError] = useState('');

  useEffect(() => {
    if (!targetUserId || !canView) {
      setMedicines([]);
      setSchedules([]);
      setInventoryRecords([]);
      setRefillHistory([]);
      setAdjustments([]);
      setLoading(false);
      return undefined;
    }

    setLoading(true);
    setError('');
    let readyCount = 0;
    const markReady = () => {
      readyCount += 1;
      if (readyCount >= 2) setLoading(false);
    };

    const unsubMeds = subscribeToPatientMedicines(
      targetUserId,
      (list) => {
        setMedicines(list);
        markReady();
      },
      () => markReady()
    );

    const unsubSch = subscribeToPatientSchedules(
      targetUserId,
      setSchedules,
      () => {}
    );

    const unsubInv = subscribeToUserInventory(
      targetUserId,
      (list) => {
        setInventoryRecords(list);
        markReady();
      },
      (err) => {
        setError(
          err?.code === 'permission-denied'
            ? 'Refill inventory access is not granted for this profile.'
            : err?.message || 'Unable to load medicine inventory.'
        );
        markReady();
      }
    );

    const unsubRefills = subscribeToRefillHistory(
      targetUserId,
      setRefillHistory,
      () => {}
    );

    const unsubAdj = subscribeToInventoryAdjustments(
      targetUserId,
      setAdjustments,
      () => {}
    );

    return () => {
      unsubMeds();
      unsubSch();
      unsubInv();
      unsubRefills();
      unsubAdj();
    };
  }, [targetUserId, canView]);

  const effectiveTz = timezone || getBrowserTimezone();
  const todayIso = useMemo(() => getTodayIsoInTimezone(effectiveTz), [effectiveTz]);

  const medicineMap = useMemo(() => {
    const map = {};
    for (const m of medicines) {
      const id = m.docId || m.medicineId;
      if (id) map[id] = m;
      if (m.medicineId) map[m.medicineId] = m;
    }
    return map;
  }, [medicines]);

  const inventoryByMedicineId = useMemo(() => {
    const map = {};
    for (const inv of inventoryRecords) {
      map[inv.medicineId || inv.id] = inv;
    }
    return map;
  }, [inventoryRecords]);

  // Live projections merged with existing medicines & schedules (single source of truth)
  const projectedInventory = useMemo(() => {
    return inventoryRecords.map((inv) => {
      const medId = inv.medicineId || inv.id;
      const med = medicineMap[medId] || null;
      const proj = computeInventoryProjection({
        inventory: inv,
        medicine: med,
        schedules,
        todayIso,
        timezone: effectiveTz,
      });
      return {
        ...inv,
        ...proj,
        medicineId: medId,
        medicineName: med?.medicineName || inv.medicineName || 'Medicine',
        medicineStrength: med?.strength || '',
        medicineStatus: med?.status || 'active',
        dosageInstructions: med?.dosageInstructions || '',
        frequency: med?.frequency || '',
      };
    });
  }, [inventoryRecords, medicineMap, schedules, todayIso, effectiveTz]);

  const untrackedActiveMedicines = useMemo(
    () =>
      medicines.filter(
        (m) => m.status === 'active' && !inventoryByMedicineId[m.docId || m.medicineId]
      ),
    [medicines, inventoryByMedicineId]
  );

  const portfolio = useMemo(
    () => summarizeRefillPortfolio(projectedInventory),
    [projectedInventory]
  );

  return {
    medicines,
    schedules,
    medicineMap,
    inventoryRecords,
    inventoryByMedicineId,
    projectedInventory,
    untrackedActiveMedicines,
    portfolio,
    refillHistory,
    adjustments,
    todayIso,
    loading,
    error,
  };
}
