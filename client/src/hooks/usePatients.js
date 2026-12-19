import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from './useAuth';
import { useDebouncedValue } from './useDebounce';
import {
  createPatientRecord,
  fetchPatientsForPharmacist,
  listApprovedPharmacists,
  reassignPatientPharmacist,
  setPatientStatus,
  updatePatientByPharmacist,
} from '../services/patientService';
import { computePatientStats, filterAndSortPatients } from '../utils/patientValidation';

export function usePatients({ pageSize = 50 } = {}) {
  const { firebaseUser, userProfile } = useAuth();
  const isAdmin = userProfile?.role === 'admin';
  const isApprovedPharmacist =
    userProfile?.role === 'pharmacist' && userProfile?.accountStatus === 'approved';

  const [patients, setPatients] = useState([]);
  const [pharmacists, setPharmacists] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [lastDoc, setLastDoc] = useState(null);
  const [hasMore, setHasMore] = useState(false);

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 300);
  const [statusFilter, setStatusFilter] = useState('all');
  const [pharmacistFilter, setPharmacistFilter] = useState('all');
  const [sortBy, setSortBy] = useState('newest');

  const loadInitial = useCallback(async () => {
    if (!firebaseUser || (!isApprovedPharmacist && !isAdmin)) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError('');
    try {
      const [result, pharmList] = await Promise.all([
        fetchPatientsForPharmacist({
          pharmacistId: firebaseUser.uid,
          isAdmin,
          pageSize,
        }),
        listApprovedPharmacists().catch(() => []),
      ]);
      setPatients(result.patients);
      setLastDoc(result.lastDoc);
      setHasMore(result.hasMore);
      setPharmacists(pharmList);
    } catch (err) {
      setError(err.message || 'Unable to load patient records.');
    } finally {
      setLoading(false);
    }
  }, [firebaseUser, isApprovedPharmacist, isAdmin, pageSize]);

  useEffect(() => {
    loadInitial();
  }, [loadInitial]);

  const loadMore = useCallback(async () => {
    if (!firebaseUser || !hasMore || !lastDoc || loadingMore) return;
    setLoadingMore(true);
    setError('');
    try {
      const result = await fetchPatientsForPharmacist({
        pharmacistId: firebaseUser.uid,
        isAdmin,
        pageSize,
        lastDoc,
      });
      setPatients((prev) => {
        const seen = new Set(prev.map((p) => p.docId));
        const merged = [...prev];
        for (const item of result.patients) {
          if (!seen.has(item.docId)) merged.push(item);
        }
        return merged;
      });
      setLastDoc(result.lastDoc);
      setHasMore(result.hasMore);
    } catch (err) {
      setError(err.message || 'Failed to load additional patient records.');
    } finally {
      setLoadingMore(false);
    }
  }, [firebaseUser, hasMore, lastDoc, loadingMore, isAdmin, pageSize]);

  const addPatient = useCallback(
    async ({ formValues, photoFile, assignedPharmacistId, onUploadProgress }) => {
      const targetPharmacist = isAdmin && assignedPharmacistId ? assignedPharmacistId : firebaseUser.uid;
      const created = await createPatientRecord({
        formValues,
        photoFile,
        createdBy: firebaseUser.uid,
        assignedPharmacistId: targetPharmacist,
        existingPatients: patients,
        onUploadProgress,
      });
      setPatients((prev) => [created, ...prev]);
      return created;
    },
    [firebaseUser, isAdmin, patients]
  );

  const editPatient = useCallback(
    async ({ patientDocId, formValues, photoFile, onUploadProgress }) => {
      const updated = await updatePatientByPharmacist({
        patientDocId,
        formValues,
        photoFile,
        existingPatients: patients,
        onUploadProgress,
      });
      setPatients((prev) => prev.map((p) => (p.docId === patientDocId ? updated : p)));
      return updated;
    },
    [patients]
  );

  const toggleStatus = useCallback(
    async (patientDocId, targetStatus) => {
      const updated = await setPatientStatus(patientDocId, targetStatus, firebaseUser.uid);
      setPatients((prev) => prev.map((p) => (p.docId === patientDocId ? updated : p)));
      return updated;
    },
    [firebaseUser]
  );

  const reassignPatient = useCallback(
    async ({ patientDocId, newPharmacistId, reason }) => {
      const newPharmacist = await reassignPatientPharmacist({
        patientDocId,
        newPharmacistId,
        assignedBy: firebaseUser.uid,
        reason,
      });
      if (!isAdmin && newPharmacistId !== firebaseUser.uid) {
        setPatients((prev) => prev.filter((p) => p.docId !== patientDocId));
      } else {
        setPatients((prev) =>
          prev.map((p) =>
            p.docId === patientDocId ? { ...p, assignedPharmacistId: newPharmacistId } : p
          )
        );
      }
      return newPharmacist;
    },
    [firebaseUser, isAdmin]
  );

  const stats = useMemo(() => computePatientStats(patients), [patients]);

  const filteredPatients = useMemo(
    () =>
      filterAndSortPatients(patients, {
        search: debouncedSearch,
        statusFilter,
        pharmacistFilter,
        sortBy,
      }),
    [patients, debouncedSearch, statusFilter, pharmacistFilter, sortBy]
  );

  const pharmacistMap = useMemo(() => {
    const map = {};
    for (const ph of pharmacists) {
      map[ph.userId] = ph;
    }
    if (firebaseUser && userProfile?.role === 'pharmacist' && !map[firebaseUser.uid]) {
      map[firebaseUser.uid] = {
        userId: firebaseUser.uid,
        fullName: userProfile.fullName || 'Current Pharmacist',
        pharmacyName: userProfile.pharmacyName || '',
        email: userProfile.email || '',
      };
    }
    return map;
  }, [pharmacists, firebaseUser, userProfile]);

  const resetFilters = useCallback(() => {
    setSearch('');
    setStatusFilter('all');
    setPharmacistFilter('all');
    setSortBy('newest');
  }, []);

  return {
    patients,
    filteredPatients,
    stats,
    pharmacists,
    pharmacistMap,
    loading,
    loadingMore,
    error,
    hasMore,
    search,
    setSearch,
    statusFilter,
    setStatusFilter,
    pharmacistFilter,
    setPharmacistFilter,
    sortBy,
    setSortBy,
    resetFilters,
    refresh: loadInitial,
    loadMore,
    addPatient,
    editPatient,
    toggleStatus,
    reassignPatient,
  };
}
