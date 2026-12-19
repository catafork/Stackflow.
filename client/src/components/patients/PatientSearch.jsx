import { RotateCcw, Search } from 'lucide-react';
import {
  PATIENT_SORT_OPTIONS,
  PATIENT_STATUS_FILTERS,
} from '../../utils/patientValidation';

export function PatientSearch({
  search,
  onSearchChange,
  statusFilter,
  onStatusFilterChange,
  sortBy,
  onSortChange,
  pharmacists = [],
  pharmacistFilter = 'all',
  onPharmacistFilterChange = null,
  showPharmacistFilter = false,
  onReset = null,
  totalCount = 0,
  filteredCount = 0,
}) {
  const hasActiveFilters =
    Boolean(search.trim()) ||
    statusFilter !== 'all' ||
    (showPharmacistFilter && pharmacistFilter !== 'all') ||
    sortBy !== 'newest';

  return (
    <div className="form-stack" style={{ gap: '0.75rem' }}>
      <div className={`filter-toolbar ${showPharmacistFilter ? 'filter-toolbar-4' : ''}`}>
        <div className="form-field">
          <label htmlFor="patient-search-input" className="form-label">
            Search Patients
          </label>
          <div className="search-input-wrap">
            <Search size={18} className="search-input-icon" aria-hidden="true" />
            <input
              id="patient-search-input"
              type="search"
              className="input"
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search by name, Patient ID, phone, or email..."
            />
          </div>
        </div>

        <div className="form-field">
          <label htmlFor="patient-status-filter" className="form-label">
            Filter Status
          </label>
          <select
            id="patient-status-filter"
            className="select"
            value={statusFilter}
            onChange={(e) => onStatusFilterChange(e.target.value)}
          >
            {PATIENT_STATUS_FILTERS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {showPharmacistFilter && onPharmacistFilterChange && (
          <div className="form-field">
            <label htmlFor="patient-pharmacist-filter" className="form-label">
              Assigned Pharmacist
            </label>
            <select
              id="patient-pharmacist-filter"
              className="select"
              value={pharmacistFilter}
              onChange={(e) => onPharmacistFilterChange(e.target.value)}
            >
              <option value="all">All Pharmacists</option>
              {pharmacists.map((ph) => (
                <option key={ph.userId} value={ph.userId}>
                  {ph.fullName} {ph.pharmacyName ? `(${ph.pharmacyName})` : ''}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="form-field">
          <label htmlFor="patient-sort-select" className="form-label">
            Sort By
          </label>
          <select
            id="patient-sort-select"
            className="select"
            value={sortBy}
            onChange={(e) => onSortChange(e.target.value)}
          >
            {PATIENT_SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {onReset && (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onReset}
            disabled={!hasActiveFilters}
            title="Clear search and filters"
          >
            <RotateCcw size={16} />
            <span>Reset</span>
          </button>
        )}
      </div>

      <div className="text-muted text-sm">
        Showing <strong>{filteredCount}</strong> of <strong>{totalCount}</strong> patient{' '}
        {totalCount === 1 ? 'record' : 'records'}
      </div>
    </div>
  );
}
