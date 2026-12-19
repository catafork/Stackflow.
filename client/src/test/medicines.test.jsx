import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { MedicineDetailsView } from '../components/medicines/MedicineDetails';
import { MedicineForm } from '../components/medicines/MedicineForm';
import { MedicineScheduleForm } from '../components/medicines/MedicineScheduleForm';
import { MedicineTable } from '../components/medicines/MedicineTable';
import { PatientDetails } from '../components/patients/PatientDetails';
import { ProtectedRoute } from '../components/protected/ProtectedRoute';
import { AuthContext } from '../context/AuthContext';
import {
  buildUpcomingScheduleList,
  computeMedicineOverviewStats,
  detectDuplicateSchedule,
  filterAndSortMedicines,
  generateMedicineId,
  generateScheduleId,
  isMedicineReviewDue,
  shouldAutoCompleteMedicine,
  validateMedicineForm,
  validateScheduleForm,
} from '../utils/medicineValidation';

const SAMPLE_PROFILES = [
  {
    docId: 'user-a',
    patientId: 'user-a',
    fullName: 'Alice Carter',
    phoneNumber: '+1 555 111 2222',
    status: 'active',
    isSelf: true,
    emergencyContact: { name: 'Mark Carter', phoneNumber: '+1 555 999 0000', relationship: 'Son' },
    createdAt: new Date().toISOString(),
  },
  {
    docId: 'user-b',
    patientId: 'user-b',
    fullName: 'Benjamin Reed',
    phoneNumber: '+1 555 333 4444',
    status: 'active',
    emergencyContact: { name: 'Clara Reed', phoneNumber: '+1 555 888 7777', relationship: 'Spouse' },
    createdAt: new Date().toISOString(),
  },
];

const SAMPLE_MEDICINES = [
  {
    docId: 'MED-2026-AAA111',
    medicineId: 'MED-2026-AAA111',
    patientId: 'user-a',
    pharmacistId: 'user-a',
    medicineName: 'Metformin HCl',
    genericName: 'Metformin',
    strength: '500 mg',
    dosageInstructions: 'Take 1 tablet twice daily with meals',
    administrationRoute: 'Oral',
    frequency: 'Twice daily',
    startDate: '2026-12-01',
    endDate: '2027-03-01',
    prescriptionId: 'RX-2026-0042',
    prescribingInformation: {
      prescriberName: 'Dr. Elena Morales',
      clinicName: 'City Medical Center',
      prescriptionDate: '2026-12-01',
      verifiedByPharmacist: true,
    },
    status: 'active',
    createdAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    docId: 'MED-2026-BBB222',
    medicineId: 'MED-2026-BBB222',
    patientId: 'user-b',
    pharmacistId: 'user-b',
    medicineName: 'Amoxicillin',
    genericName: 'Amoxicillin Trihydrate',
    strength: '250 mg',
    dosageInstructions: 'Take 1 capsule every 8 hours',
    administrationRoute: 'Oral',
    frequency: 'Three times daily',
    startDate: '2026-11-01',
    endDate: '2026-11-10',
    prescriptionId: 'RX-2026-0010',
    prescribingInformation: { verifiedByPharmacist: true },
    status: 'completed',
    createdAt: new Date(Date.now() - 45 * 24 * 60 * 60 * 1000).toISOString(),
    updatedAt: new Date(Date.now() - 40 * 24 * 60 * 60 * 1000).toISOString(),
  },
];

const SAMPLE_SCHEDULES = [
  {
    docId: 'SCH-2026-111AAA',
    scheduleId: 'SCH-2026-111AAA',
    medicineId: 'MED-2026-AAA111',
    patientId: 'user-a',
    pharmacistId: 'user-a',
    frequency: 'Twice daily',
    scheduledTimes: ['08:00', '20:00'],
    daysOfWeek: [],
    startDate: '2026-12-01',
    endDate: '2027-03-01',
    timezone: 'Asia/Kathmandu',
    dosageInstructions: 'Take 1 tablet twice daily with meals',
    status: 'active',
  },
];

describe('Medicine & Schedule Validation, Search, Upcoming & Auto-Completion', () => {
  it('generates formatted medicine and schedule IDs', () => {
    expect(generateMedicineId()).toMatch(/^MED-\d{4}-[A-Z0-9]{6}$/);
    expect(generateScheduleId()).toMatch(/^SCH-\d{4}-[A-Z0-9]{6}$/);
  });

  it('validates medicine fields and requires verified prescription attestation', () => {
    const errors = validateMedicineForm({
      patientId: '',
      medicineName: 'A',
      strength: '',
      dosageInstructions: '',
      administrationRoute: '',
      frequency: '',
      startDate: '2026-12-20',
      endDate: '2026-12-10',
      verifiedByPharmacist: false,
    });
    expect(errors.patientId).toBeTruthy();
    expect(errors.medicineName).toBeTruthy();
    expect(errors.strength).toBeTruthy();
    expect(errors.dosageInstructions).toBeTruthy();
    expect(errors.endDate).toBeTruthy();
    expect(errors.verifiedByPharmacist).toBeTruthy();
  });

  it('enforces schedule bounds within prescribed treatment period and prevents duplicates', () => {
    const outOfBounds = validateScheduleForm(
      {
        frequency: 'Twice daily',
        scheduledTimes: ['08:00'],
        startDate: '2026-11-15',
        endDate: '2027-04-01',
        timezone: 'Asia/Kathmandu',
      },
      SAMPLE_MEDICINES[0]
    );
    expect(outOfBounds.startDate).toMatch(/cannot start before/i);
    expect(outOfBounds.endDate).toMatch(/cannot extend past/i);

    const dup = detectDuplicateSchedule(SAMPLE_SCHEDULES, {
      scheduledTimes: ['20:00', '08:00'],
      daysOfWeek: [],
      startDate: '2026-12-15',
      endDate: '2027-01-15',
    });
    expect(dup?.scheduleId).toBe('SCH-2026-111AAA');

    const nonDup = detectDuplicateSchedule(SAMPLE_SCHEDULES, {
      scheduledTimes: ['12:00'],
      daysOfWeek: [],
      startDate: '2026-12-15',
      endDate: '2027-01-15',
    });
    expect(nonDup).toBeNull();
  });

  it('filters and sorts medicines by name, generic, ID, owner, status, and dates', () => {
    const ownerMap = {
      'user-a': SAMPLE_PROFILES[0],
      'user-b': SAMPLE_PROFILES[1],
    };

    expect(filterAndSortMedicines(SAMPLE_MEDICINES, { search: 'metformin' }, ownerMap)).toHaveLength(1);
    expect(filterAndSortMedicines(SAMPLE_MEDICINES, { search: 'Benjamin' }, ownerMap)).toHaveLength(1);
    expect(filterAndSortMedicines(SAMPLE_MEDICINES, { search: 'RX-2026-0042' }, ownerMap)).toHaveLength(1);
    expect(filterAndSortMedicines(SAMPLE_MEDICINES, { statusFilter: 'active' }, ownerMap)).toHaveLength(1);
    expect(filterAndSortMedicines(SAMPLE_MEDICINES, { statusFilter: 'completed' }, ownerMap)).toHaveLength(1);

    const asc = filterAndSortMedicines(SAMPLE_MEDICINES, { sortBy: 'name_asc' }, ownerMap);
    expect(asc[0].medicineName).toBe('Amoxicillin');
  });

  it('builds chronological upcoming schedules', () => {
    const upcoming = buildUpcomingScheduleList(
      SAMPLE_SCHEDULES,
      { 'MED-2026-AAA111': SAMPLE_MEDICINES[0] },
      { 'user-a': SAMPLE_PROFILES[0] },
      '2026-12-19'
    );
    expect(upcoming).toHaveLength(2);
    expect(upcoming[0].scheduledTime).toBe('08:00');
    expect(upcoming[1].scheduledTime).toBe('20:00');
  });

  it('auto-completes expired medicines only when review hold is not set', () => {
    const expiredAuto = {
      docId: 'MED-EXP-1',
      medicineId: 'MED-EXP-1',
      status: 'active',
      endDate: '2026-12-10',
      requiresPharmacistReview: false,
    };
    const expiredNeedsMedReview = {
      ...expiredAuto,
      docId: 'MED-EXP-2',
      medicineId: 'MED-EXP-2',
      requiresPharmacistReview: true,
    };
    const schedules = [
      {
        medicineId: 'MED-EXP-3',
        status: 'active',
        requiresPharmacistReview: true,
      },
    ];

    expect(shouldAutoCompleteMedicine(expiredAuto, schedules, '2026-12-19')).toBe(true);
    expect(shouldAutoCompleteMedicine(expiredNeedsMedReview, schedules, '2026-12-19')).toBe(false);
    expect(isMedicineReviewDue(expiredNeedsMedReview, schedules, '2026-12-19')).toBe(true);

    const stats = computeMedicineOverviewStats(
      [expiredAuto, expiredNeedsMedReview, SAMPLE_MEDICINES[1]],
      schedules,
      '2026-12-19'
    );
    expect(stats).toEqual({
      total: 3,
      active: 2,
      completed: 1,
      discontinued: 0,
      reviewRequired: 1,
    });
  });
});

describe('Medicine UI & User-Controlled Permission Gating', () => {
  it('validates and submits MedicineForm', async () => {
    const onSubmit = vi.fn();
    render(<MedicineForm patients={SAMPLE_PROFILES} onSubmit={onSubmit} />);

    fireEvent.click(screen.getByRole('button', { name: /save medicine record/i }));
    expect(onSubmit).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/care profile \/ account/i), {
      target: { value: 'user-a' },
    });
    fireEvent.change(screen.getByLabelText(/medicine name/i), {
      target: { value: 'Lisinopril' },
    });
    fireEvent.change(screen.getByLabelText(/medicine strength/i), {
      target: { value: '10 mg' },
    });
    fireEvent.change(screen.getByLabelText(/^dosage instructions/i), {
      target: { value: 'Take 1 tablet by mouth once daily' },
    });
    fireEvent.click(screen.getByLabelText(/i confirm these medicine details/i));
    fireEvent.click(screen.getByRole('button', { name: /save medicine record/i }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0].medicineName).toBe('Lisinopril');
  });

  it('locks prescription fields when connected user is denied managePrescriptions permission', () => {
    render(
      <MedicineForm
        initialMedicine={SAMPLE_MEDICINES[0]}
        canManagePrescriptions={false}
        onSubmit={() => {}}
      />
    );

    expect(screen.getByText(/manage prescriptions: denied/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/prescription reference id/i)).toBeDisabled();
    expect(screen.getByLabelText(/prescribing doctor/i)).toBeDisabled();
    expect(screen.getByLabelText(/medicine name/i)).not.toBeDisabled();
  });

  it('allows adding multiple daily times and submits MedicineScheduleForm', async () => {
    const onSubmit = vi.fn();
    render(<MedicineScheduleForm medicine={SAMPLE_MEDICINES[0]} onSubmit={onSubmit} />);

    // Twice daily auto-selects Wake-up (07:00) and Dinner (19:30)
    expect(screen.getByLabelText('Reminder time 1')).toHaveValue('07:00');
    expect(screen.getByLabelText('Reminder time 2')).toHaveValue('19:30');

    fireEvent.click(screen.getByRole('button', { name: /add time/i }));
    expect(screen.getByLabelText('Reminder time 3')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /create medicine schedule/i }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0].scheduledTimes).toEqual(['07:00', '19:30', '20:00']);
  });

  it('renders MedicineTable and MedicineDetailsView cleanly', () => {
    const onView = vi.fn();
    render(
      <MemoryRouter>
        <MedicineTable
          medicines={SAMPLE_MEDICINES}
          patientMap={{ 'user-a': SAMPLE_PROFILES[0] }}
          scheduleCountByMedicine={{ 'MED-2026-AAA111': 1 }}
          onView={onView}
        />
        <MedicineDetailsView
          medicine={SAMPLE_MEDICINES[0]}
          patient={SAMPLE_PROFILES[0]}
          schedules={SAMPLE_SCHEDULES}
          canManage
        />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: 'View Metformin HCl' }));
    expect(onView).toHaveBeenCalledWith(SAMPLE_MEDICINES[0]);
    expect(screen.getByText('Basic Information')).toBeInTheDocument();
    expect(screen.getByText('Dr. Elena Morales')).toBeInTheDocument();
  });

  it('allows all verified users equal route access to /medicines regardless of profile tag', () => {
    for (const tag of ['patient', 'family_member', 'pharmacist']) {
      const { unmount } = render(
        <AuthContext.Provider
          value={{
            firebaseUser: { uid: `u-${tag}`, emailVerified: true },
            userProfile: { profileTag: tag, role: tag, accountStatus: 'active' },
            loading: false,
          }}
        >
          <MemoryRouter initialEntries={['/medicines']}>
            <Routes>
              <Route
                path="/medicines"
                element={
                  <ProtectedRoute>
                    <div>Unified Medicines Hub</div>
                  </ProtectedRoute>
                }
              />
            </Routes>
          </MemoryRouter>
        </AuthContext.Provider>
      );
      expect(screen.getByText('Unified Medicines Hub')).toBeInTheDocument();
      unmount();
    }
  });

  it('hides medicine records when viewMedicines permission is denied', () => {
    render(
      <PatientDetails
        patient={SAMPLE_PROFILES[0]}
        medicines={SAMPLE_MEDICINES}
        schedules={SAMPLE_SCHEDULES}
        accessInfo={{
          accessStatus: 'active',
          permissions: {
            viewBasicInfo: true,
            viewEmergencyContact: true,
            viewMedicines: false,
          },
        }}
      />
    );
    expect(
      screen.getByText(/medicine records and schedules are hidden according to the patient/i)
    ).toBeInTheDocument();
    expect(screen.queryByText('Metformin HCl')).not.toBeInTheDocument();
  });
});
