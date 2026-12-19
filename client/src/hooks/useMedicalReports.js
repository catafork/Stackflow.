import { useEffect, useMemo, useState } from 'react';
import { subscribeToMedicalReports } from '../services/medicalReportService';
import { buildComparableLabHistory } from '../utils/aiMedicalValidation';
import { useDebouncedValue } from './useDebounce';

export function useMedicalReports(ownerId, enabled = true) {
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(Boolean(ownerId && enabled));
  const [error, setError] = useState('');

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 350);
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  useEffect(() => {
    if (!ownerId || !enabled) {
      setReports([]);
      setLoading(false);
      setError('');
      return undefined;
    }

    setLoading(true);
    setError('');
    const unsub = subscribeToMedicalReports(
      ownerId,
      (list) => {
        setReports(list);
        setLoading(false);
      },
      (err) => {
        setReports([]);
        setError(
          err?.code === 'permission-denied'
            ? 'You do not have View Medical Reports permission for this profile.'
            : err?.message || 'Unable to load medical reports.'
        );
        setLoading(false);
      }
    );

    return () => unsub();
  }, [ownerId, enabled]);

  const filteredReports = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return reports.filter((rep) => {
      if (categoryFilter !== 'all' && rep.category !== categoryFilter) return false;
      if (statusFilter !== 'all' && rep.processingStatus !== statusFilter) return false;
      if (dateFrom && rep.reportDate && rep.reportDate < dateFrom) return false;
      if (dateTo && rep.reportDate && rep.reportDate > dateTo) return false;
      if (q) {
        const hay = [
          rep.title,
          rep.category,
          rep.description,
          rep.fileName,
          rep.aiSummary?.reportInfo?.facilityName,
          rep.aiSummary?.reportInfo?.patientName,
          rep.extractedText,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [reports, debouncedSearch, categoryFilter, statusFilter, dateFrom, dateTo]);

  const stats = useMemo(() => {
    const byCategory = {};
    let completed = 0;
    let needsVerification = 0;
    let processing = 0;
    let failed = 0;

    for (const r of reports) {
      byCategory[r.category] = (byCategory[r.category] || 0) + 1;
      if (r.processingStatus === 'completed') completed += 1;
      else if (r.processingStatus === 'needs_verification') needsVerification += 1;
      else if (r.processingStatus === 'processing' || r.processingStatus === 'uploaded') {
        processing += 1;
      } else if (r.processingStatus === 'failed') failed += 1;
    }

    return {
      total: reports.length,
      completed,
      needsVerification,
      processing,
      failed,
      categoryCount: Object.keys(byCategory).length,
      byCategory,
    };
  }, [reports]);

  const comparableLabs = useMemo(() => buildComparableLabHistory(reports), [reports]);

  const resetFilters = () => {
    setSearch('');
    setCategoryFilter('all');
    setStatusFilter('all');
    setDateFrom('');
    setDateTo('');
  };

  return {
    reports,
    filteredReports,
    stats,
    comparableLabs,
    loading,
    error,
    search,
    setSearch,
    categoryFilter,
    setCategoryFilter,
    statusFilter,
    setStatusFilter,
    dateFrom,
    setDateFrom,
    dateTo,
    setDateTo,
    resetFilters,
  };
}
