import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createMedicineRecord,
  fetchMedicinesForOwners,
  fetchMedicinesPageForPatient,
  syncExpiredMedicinesToCompleted,
  updateMedicineRecord,
  updateMedicineStatus,
} from '../services/medicineService';
import {
  computeMedicineOverviewStats,
  filterAndSortMedicines,
} from '../utils/medicineValidation';
import { useAuth } from './useAuth';
import { useDebouncedValue } from './useDebounce';

const MEDICINES_PAGE_SIZE = 30;

/**
 * Equal medicine management hook for all verified users.
 * Loads medicines for the specified `ownerIds` (defaults to the current user's own UID)
 * or a single `patientId`, with zero role/tag restrictions.
 */
export function useMedicines({
  patientId = null,
  ownerIds = null,
  editableOwnerIds = null,
  patientMap = {},
  schedules = [],
} = {}) {
  const { firebaseUser } = useAuth();
  const autoCompletedIdsRef = useRef(new Set());

  const [medicines, setMedicines] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [lastDoc, setLastDoc] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState('');

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 300);
  const [statusFilter, setStatusFilter] = useState('all');
  const [patientFilter, setPatientFilter] = useState(patientId || 'all');
  const [startDateFrom, setStartDateFrom] = useState('');
  const [endDateTo, setEndDateTo] = useState('');
  const [sortBy, setSortBy] = useState('newest');

  // Keep internal patientFilter in sync when caller switches between My Medicines
  // and a connected family member's medicines (prevents stale filtering on old UID).
  useEffect(() => {
    setPatientFilter(patientId || 'all');
  }, [patientId]);

  const ownerIdsKey = useMemo(() => {
    if (patientId) return patientId;
    if (Array.isArray(ownerIds)) return [...new Set(ownerIds.filter(Boolean))].sort().join(',');
    return firebaseUser?.uid || '';
  }, [patientId, ownerIds, firebaseUser?.uid]);

  const loadInitial = useCallback(
    async ({ forceRefresh = false } = {}) => {
      if (!firebaseUser || !ownerIdsKey) {
        setMedicines([]);
        setLastDoc(null);
        setHasMore(false);
        setLoading(false);
        return;
      }

      setLoading(true);
      setError('');
      try {
        const ids = ownerIdsKey.split(',').filter(Boolean);
        if (ids.length === 1) {
          const page = await fetchMedicinesPageForPatient({
            patientId: ids[0],
            pageSize: MEDICINES_PAGE_SIZE,
            lastDoc: null,
            forceRefresh,
          });
          setMedicines(page.medicines);
          setLastDoc(page.lastDoc);
          setHasMore(page.hasMore);
        } else {
          const list = await fetchMedicinesForOwners(ids);
          setMedicines(list);
          setLastDoc(null);
          setHasMore(false);
        }
      } catch (err) {
        setError(err.message || 'Unable to load medicine records.');
      } finally {
        setLoading(false);
      }
    },
    [firebaseUser, ownerIdsKey]
  );

  const loadMore = useCallback(async () => {
    const ids = ownerIdsKey.split(',').filter(Boolean);
    if (!firebaseUser || ids.length !== 1 || !hasMore || !lastDoc || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await fetchMedicinesPageForPatient({
        patientId: ids[0],
        pageSize: MEDICINES_PAGE_SIZE,
        lastDoc,
      });
      setMedicines((prev) => {
        const seen = new Set(prev.map((m) => m.docId || m.medicineId));
        const next = [...prev];
        for (const item of page.medicines) {
          const id = item.docId || item.medicineId;
          if (!seen.has(id)) {
            seen.add(id);
            next.push(item);
          }
        }
        return next;
      });
      setLastDoc(page.lastDoc);
      setHasMore(page.hasMore);
    } catch (err) {
      setError(err.message || 'Unable to load additional medicines.');
    } finally {
      setLoadingMore(false);
    }
  }, [firebaseUser, ownerIdsKey, hasMore, lastDoc, loadingMore]);

  useEffect(() => {
    loadInitial();
  }, [loadInitial]);

  // Automatically mark active medicines whose endDate passed as completed
  // ONLY for owners the current user is allowed to edit (self or editMedicines-granted).
  useEffect(() => {
    if (!firebaseUser || loading || medicines.length === 0) return;

    const editableSet = new Set(
      Array.isArray(editableOwnerIds) ? editableOwnerIds : [firebaseUser.uid]
    );

    const candidates = medicines.filter(
      (m) =>
        editableSet.has(m.patientId) &&
        !autoCompletedIdsRef.current.has(m.docId || m.medicineId)
    );
    if (candidates.length === 0) return;

    let active = true;
    syncExpiredMedicinesToCompleted({
      medicines: candidates,
      schedules,
      updatedBy: firebaseUser.uid,
    }).then((completedList) => {
      if (!active || completedList.length === 0) return;
      const completedMap = {};
      for (const item of completedList) {
        const id = item.docId || item.medicineId;
        autoCompletedIdsRef.current.add(id);
        completedMap[id] = item;
      }
      setMedicines((prev) =>
        prev.map((m) => completedMap[m.docId || m.medicineId] || m)
      );
    });

    return () => {
      active = false;
    };
  }, [firebaseUser, editableOwnerIds, loading, medicines, schedules]);

  const addMedicine = useCallback(
    async ({ formValues, canManagePrescriptions = true }) => {
      const created = await createMedicineRecord({
        formValues: {
          ...formValues,
          patientId: formValues.patientId || firebaseUser.uid,
        },
        pharmacistId: firebaseUser.uid,
        createdBy: firebaseUser.uid,
        canManagePrescriptions,
      });
      setMedicines((prev) => [created, ...prev]);
      return created;
    },
    [firebaseUser]
  );

  const editMedicine = useCallback(
    async ({ existingMedicine, formValues, canManagePrescriptions = true }) => {
      const updated = await updateMedicineRecord({
        existingMedicine,
        formValues,
        updatedBy: firebaseUser.uid,
        canManagePrescriptions,
      });
      const id = updated.docId || updated.medicineId;
      setMedicines((prev) => prev.map((m) => ((m.docId || m.medicineId) === id ? updated : m)));
      return updated;
    },
    [firebaseUser]
  );

  const changeMedicineStatus = useCallback(
    async ({ existingMedicine, status, reason = '' }) => {
      const updated = await updateMedicineStatus({
        existingMedicine,
        status,
        reason,
        updatedBy: firebaseUser.uid,
      });
      const id = updated.docId || updated.medicineId;
      setMedicines((prev) => prev.map((m) => ((m.docId || m.medicineId) === id ? updated : m)));
      return updated;
    },
    [firebaseUser]
  );

  const overviewStats = useMemo(
    () => computeMedicineOverviewStats(medicines, schedules),
    [medicines, schedules]
  );

  const activePatientFilter = patientId || patientFilter;

  const filteredMedicines = useMemo(
    () =>
      filterAndSortMedicines(
        medicines,
        {
          search: debouncedSearch,
          statusFilter,
          patientFilter: activePatientFilter,
          startDateFrom,
          endDateTo,
          sortBy,
        },
        patientMap
      ),
    [
      medicines,
      debouncedSearch,
      statusFilter,
      activePatientFilter,
      startDateFrom,
      endDateTo,
      sortBy,
      patientMap,
    ]
  );

  const resetFilters = useCallback(() => {
    setSearch('');
    setStatusFilter('all');
    setPatientFilter(patientId || 'all');
    setStartDateFrom('');
    setEndDateTo('');
    setSortBy('newest');
  }, [patientId]);

  return {
    medicines,
    filteredMedicines,
    overviewStats,
    loading,
    loadingMore,
    error,
    hasMore,
    search,
    setSearch,
    statusFilter,
    setStatusFilter,
    patientFilter,
    setPatientFilter,
    startDateFrom,
    setStartDateFrom,
    endDateTo,
    setEndDateTo,
    sortBy,
    setSortBy,
    resetFilters,
    refresh: () => loadInitial({ forceRefresh: true }),
    loadMore,
    addMedicine,
    editMedicine,
    changeMedicineStatus,
  };
}
