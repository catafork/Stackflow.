import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { PatientDetails } from '../components/patients/PatientDetails';
import { PatientForm } from '../components/patients/PatientForm';
import { PatientSearch } from '../components/patients/PatientSearch';
import { PatientTable } from '../components/patients/PatientTable';
import { ProtectedRoute } from '../components/protected/ProtectedRoute';
import { AuthContext } from '../context/AuthContext';
import { findDuplicatePatient } from '../services/patientService';
import {
  computePatientStats,
  filterAndSortPatients,
  generatePatientId,
  validatePatientForm,
} from '../utils/patientValidation';

const SAMPLE_PATIENTS = [
  {
    docId: 'PAT-2026-AAA111',
    patientId: 'PAT-2026-AAA111',
    fullName: 'Alice Carter',
    dateOfBirth: '1952-04-12',
    gender: 'female',
    phoneNumber: '+1 555 111 2222',
    email: 'alice@example.com',
    address: '101 Maple Ave, Springfield',
    profileImage: '',
    emergencyContact: {
      name: 'Mark Carter',
      phoneNumber: '+1 555 999 0000',
      relationship: 'Son',
    },
    assignedPharmacistId: 'pharm-1',
    status: 'active',
    createdAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    docId: 'PAT-2026-BBB222',
    patientId: 'PAT-2026-BBB222',
    fullName: 'Benjamin Reed',
    dateOfBirth: '1948-11-03',
    gender: 'male',
    phoneNumber: '+1 555 333 4444',
    email: 'ben@example.com',
    address: '45 Oak St, Shelbyville',
    profileImage: '',
    emergencyContact: {
      name: 'Clara Reed',
      phoneNumber: '+1 555 888 7777',
      relationship: 'Spouse',
    },
    assignedPharmacistId: 'pharm-2',
    status: 'inactive',
    createdAt: new Date(Date.now() - 60 * 24 * 60 * 60 * 1000).toISOString(),
    updatedAt: new Date().toISOString(),
  },
];

describe('Care Profile Validation, Duplicates, Stats, Search & Sorting', () => {
  it('generates formatted unique patient IDs', () => {
    const id = generatePatientId();
    expect(id).toMatch(/^PAT-\d{4}-[A-Z0-9]{6}$/);
  });

  it('validates required personal & emergency contact fields and rejects future DOB', () => {
    const errors = validatePatientForm({
      fullName: 'A',
      dateOfBirth: '2099-01-01',
      phoneNumber: '123',
      email: 'not-an-email',
      address: '123',
      emergencyContactName: '',
      emergencyContactPhone: '99',
      emergencyContactRelationship: '',
    });

    expect(errors.fullName).toBeTruthy();
    expect(errors.dateOfBirth).toBeTruthy();
    expect(errors.phoneNumber).toBeTruthy();
    expect(errors.email).toBeTruthy();
    expect(errors.address).toBeTruthy();
    expect(errors.emergencyContactName).toBeTruthy();
    expect(errors.emergencyContactPhone).toBeTruthy();
    expect(errors.emergencyContactRelationship).toBeTruthy();
  });

  it('detects duplicate records by phone or email while excluding self on edit', () => {
    const dupPhone = findDuplicatePatient(SAMPLE_PATIENTS, {
      phoneNumber: '15551112222',
      email: 'other@example.com',
    });
    expect(dupPhone?.patientId).toBe('PAT-2026-AAA111');

    const dupEmail = findDuplicatePatient(SAMPLE_PATIENTS, {
      phoneNumber: '+1 555 000 0000',
      email: 'BEN@example.com',
    });
    expect(dupEmail?.patientId).toBe('PAT-2026-BBB222');

    const notDupWhenEditingSelf = findDuplicatePatient(SAMPLE_PATIENTS, {
      phoneNumber: '+1 555 111 2222',
      email: 'alice@example.com',
      excludeDocId: 'PAT-2026-AAA111',
    });
    expect(notDupWhenEditingSelf).toBeNull();
  });

  it('computes accurate total, active, inactive, and recently added counts', () => {
    const stats = computePatientStats(SAMPLE_PATIENTS, 30);
    expect(stats).toEqual({ total: 2, active: 1, inactive: 1, recent: 1 });
  });

  it('searches by name, ID, phone, email and applies filters & sorting', () => {
    expect(filterAndSortPatients(SAMPLE_PATIENTS, { search: 'BBB222' })).toHaveLength(1);
    expect(filterAndSortPatients(SAMPLE_PATIENTS, { search: '3334444' })).toHaveLength(1);
    expect(filterAndSortPatients(SAMPLE_PATIENTS, { search: 'alice@example.com' })).toHaveLength(1);
    expect(filterAndSortPatients(SAMPLE_PATIENTS, { statusFilter: 'active' })).toHaveLength(1);
    expect(filterAndSortPatients(SAMPLE_PATIENTS, { statusFilter: 'inactive' })).toHaveLength(1);
    expect(filterAndSortPatients(SAMPLE_PATIENTS, { statusFilter: 'recent' })).toHaveLength(1);

    const descName = filterAndSortPatients(SAMPLE_PATIENTS, { sortBy: 'name_desc' });
    expect(descName[0].fullName).toBe('Benjamin Reed');

    const oldest = filterAndSortPatients(SAMPLE_PATIENTS, { sortBy: 'oldest' });
    expect(oldest[0].fullName).toBe('Benjamin Reed');
  });
});

describe('Care Profile UI Components', () => {
  it('validates and submits PatientForm', async () => {
    const onSubmit = vi.fn();
    render(<PatientForm onSubmit={onSubmit} />);

    fireEvent.click(screen.getByRole('button', { name: /register patient/i }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText(/full name must be at least 2 characters/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/full name/i), { target: { value: 'Margaret Chen' } });
    fireEvent.change(screen.getByLabelText(/date of birth/i), { target: { value: '1950-05-15' } });
    fireEvent.change(screen.getByLabelText(/^phone number/i), { target: { value: '+1 555 234 5678' } });
    fireEvent.change(screen.getByLabelText(/email address/i), { target: { value: 'mchen@example.com' } });
    fireEvent.change(screen.getByLabelText(/residential address/i), {
      target: { value: '220 Pine Road, Boston' },
    });
    fireEvent.change(screen.getByLabelText(/emergency contact name/i), {
      target: { value: 'David Chen' },
    });
    fireEvent.change(screen.getByLabelText(/emergency contact phone/i), {
      target: { value: '+1 555 876 5432' },
    });
    fireEvent.change(screen.getByLabelText(/relationship with patient/i), {
      target: { value: 'Son' },
    });

    fireEvent.click(screen.getByRole('button', { name: /register patient/i }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0].formValues.fullName).toBe('Margaret Chen');
  });

  it('renders PatientTable rows, status actions, and empty state', () => {
    const onView = vi.fn();
    const onEdit = vi.fn();
    const onToggleStatus = vi.fn();

    const { rerender } = render(
      <PatientTable
        patients={SAMPLE_PATIENTS}
        pharmacistMap={{ 'pharm-1': { fullName: 'Dr. Nina Patel', pharmacyName: 'CarePlus' } }}
        onView={onView}
        onEdit={onEdit}
        onToggleStatus={onToggleStatus}
      />
    );

    expect(screen.getByText('PAT-2026-AAA111')).toBeInTheDocument();
    expect(screen.getByText('Alice Carter')).toBeInTheDocument();
    expect(screen.getByText('Dr. Nina Patel')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'View Alice Carter' }));
    expect(onView).toHaveBeenCalledWith(SAMPLE_PATIENTS[0]);

    fireEvent.click(screen.getByRole('button', { name: 'Edit Alice Carter' }));
    expect(onEdit).toHaveBeenCalledWith(SAMPLE_PATIENTS[0]);

    fireEvent.click(screen.getByRole('button', { name: 'Deactivate Alice Carter' }));
    expect(onToggleStatus).toHaveBeenCalledWith(SAMPLE_PATIENTS[0]);

    fireEvent.click(screen.getByRole('button', { name: 'Reactivate Benjamin Reed' }));
    expect(onToggleStatus).toHaveBeenCalledWith(SAMPLE_PATIENTS[1]);

    const onClear = vi.fn();
    rerender(<PatientTable patients={[]} onClearFilters={onClear} />);
    expect(screen.getByText(/no patients found/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /clear search & filters/i }));
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('renders PatientSearch controls and fires filter callbacks', () => {
    const onSearch = vi.fn();
    const onStatus = vi.fn();
    const onSort = vi.fn();

    render(
      <PatientSearch
        search=""
        onSearchChange={onSearch}
        statusFilter="all"
        onStatusFilterChange={onStatus}
        sortBy="newest"
        onSortChange={onSort}
        totalCount={2}
        filteredCount={2}
      />
    );

    fireEvent.change(screen.getByLabelText(/search patients/i), { target: { value: 'Alice' } });
    expect(onSearch).toHaveBeenCalledWith('Alice');

    fireEvent.change(screen.getByLabelText(/filter status/i), { target: { value: 'inactive' } });
    expect(onStatus).toHaveBeenCalledWith('inactive');

    fireEvent.change(screen.getByLabelText(/sort by/i), { target: { value: 'name_asc' } });
    expect(onSort).toHaveBeenCalledWith('name_asc');
  });

  it('renders PatientDetails sections and hides sections denied by connection permissions', () => {
    const { rerender } = render(
      <PatientDetails
        patient={SAMPLE_PATIENTS[0]}
        assignedPharmacist={{
          userId: 'pharm-1',
          fullName: 'Dr. Nina Patel',
          pharmacyName: 'CarePlus Pharmacy',
          phoneNumber: '+1 555 200 3000',
          email: 'nina@careplus.org',
        }}
      />
    );

    expect(screen.getByText('A. Personal Information')).toBeInTheDocument();
    expect(screen.getByText('B. Emergency Information')).toBeInTheDocument();
    expect(screen.getByText('E. Medicine Overview')).toBeInTheDocument();
    expect(screen.getByText('Mark Carter')).toBeInTheDocument();

    rerender(
      <PatientDetails
        patient={SAMPLE_PATIENTS[0]}
        assignedPharmacist={null}
        accessInfo={{
          accessStatus: 'active',
          permissions: {
            viewBasicInfo: true,
            viewEmergencyContact: false,
            viewAssignedPharmacist: false,
          },
        }}
      />
    );

    expect(screen.queryByText('Mark Carter')).not.toBeInTheDocument();
    expect(
      screen.getByText(/emergency contact details are hidden according to the patient/i)
    ).toBeInTheDocument();
  });
});

describe('Equal Access Route Verification Across Profile Tags', () => {
  function renderProtected(authValue, initialEntry) {
    return render(
      <AuthContext.Provider value={authValue}>
        <MemoryRouter initialEntries={[initialEntry]}>
          <Routes>
            <Route path="/verify-email" element={<div>Verify Email Screen</div>} />
            <Route path="/account-restricted" element={<div>Restricted Screen</div>} />
            <Route
              path="/connections"
              element={
                <ProtectedRoute>
                  <div>Connections Hub</div>
                </ProtectedRoute>
              }
            />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>
    );
  }

  it('allows Patient, Family Member, and Pharmacist tags equal access to /connections', () => {
    for (const tag of ['patient', 'family_member', 'pharmacist']) {
      const { unmount } = renderProtected(
        {
          firebaseUser: { uid: `uid-${tag}`, emailVerified: true },
          userProfile: { profileTag: tag, role: tag, accountStatus: 'active' },
          loading: false,
        },
        '/connections'
      );
      expect(screen.getByText('Connections Hub')).toBeInTheDocument();
      unmount();
    }
  });
});
