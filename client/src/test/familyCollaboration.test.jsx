import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DeletionRequestsBanner } from '../components/medicines/DeletionRequestsBanner';
import { MedicineForm } from '../components/medicines/MedicineForm';
import { buildMutualFamilyMembers } from '../utils/familyConnections';
import {
  DEFAULT_ROUTINE_TIMES,
  getAutoTimesForFrequency,
  matchRoutineSlotLabel,
} from '../utils/routineTimes';

const mockApprove = vi.fn().mockResolvedValue({ approved: true });
const mockReject = vi.fn().mockResolvedValue({ rejected: true });

vi.mock('../hooks/useAuth', () => ({
  useAuth: () => ({
    firebaseUser: { uid: 'personA', displayName: 'Person A' },
    userProfile: { fullName: 'Person A' },
  }),
}));

vi.mock('../services/medicineDeletionService', () => ({
  approveMedicineDeletionRequest: (...args) => mockApprove(...args),
  rejectMedicineDeletionRequest: (...args) => mockReject(...args),
}));

describe('Mutual Family Medicine Collaboration & Safe Deletion Confirmation', () => {
  it('enforces independent two-way permissions (Ram <-> Shyam): each person sees the other only when that owner grants permission', () => {
    const ramGrantsShyam = {
      ownerId: 'ram',
      ownerName: 'Ram',
      granteeId: 'shyam',
      granteeName: 'Shyam',
      accessStatus: 'active',
      permissions: { viewMedicines: true, editMedicines: true, sendMessages: true },
    };

    // 1. Only Ram granted Shyam permission -> Shyam can see/edit Ram's medicines,
    //    but Ram CANNOT see Shyam's medicines until Shyam grants Ram permission!
    const shyamSeesRam = buildMutualFamilyMembers({
      activeIncoming: [],
      activeOutgoing: [ramGrantsShyam],
      currentUid: 'shyam',
    });
    expect(shyamSeesRam).toHaveLength(1);
    expect(shyamSeesRam[0].uid).toBe('ram');
    expect(shyamSeesRam[0].canViewMedicines).toBe(true);
    expect(shyamSeesRam[0].canEditMedicines).toBe(true);

    const ramBeforeShyamAllows = buildMutualFamilyMembers({
      activeIncoming: [ramGrantsShyam],
      activeOutgoing: [],
      currentUid: 'ram',
    });
    expect(ramBeforeShyamAllows).toHaveLength(1);
    expect(ramBeforeShyamAllows[0].uid).toBe('shyam');
    expect(ramBeforeShyamAllows[0].canViewMedicines).toBe(false);
    expect(ramBeforeShyamAllows[0].canEditMedicines).toBe(false);
    expect(ramBeforeShyamAllows[0].grantedByMe.viewMedicines).toBe(true);

    // 2. Now Shyam independently grants Ram permission on Shyam's medicines -> BOTH can see each other!
    const shyamGrantsRam = {
      ownerId: 'shyam',
      ownerName: 'Shyam',
      granteeId: 'ram',
      granteeName: 'Ram',
      accessStatus: 'active',
      permissions: { viewMedicines: true, editMedicines: false },
    };
    const ramAfterShyamAllows = buildMutualFamilyMembers({
      activeIncoming: [ramGrantsShyam],
      activeOutgoing: [shyamGrantsRam],
      currentUid: 'ram',
    });
    expect(ramAfterShyamAllows[0].canViewMedicines).toBe(true);
    expect(ramAfterShyamAllows[0].canEditMedicines).toBe(false);
  });

  it('requires medicine owner confirmation before deleting and supports both Confirm & Keep', async () => {
    const req = {
      id: 'DEL-1',
      requestId: 'DEL-1',
      medicineId: 'MED-1',
      medicineName: 'Metformin',
      medicineStrength: '500 mg',
      ownerId: 'personA',
      requestedBy: 'personB',
      requestedByName: 'Person B',
      reason: 'Doctor stopped this dose',
      status: 'pending',
    };

    render(<DeletionRequestsBanner pendingRequests={[req]} />);

    expect(screen.getByText('Confirm Medicine Deletion')).toBeInTheDocument();
    expect(screen.getByText(/Person B/)).toBeInTheDocument();
    expect(screen.getByText(/Metformin \(500 mg\)/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Keep Medicine/i }));
    await waitFor(() => {
      expect(mockReject).toHaveBeenCalledWith(
        expect.objectContaining({ requestRecord: req, ownerUid: 'personA' })
      );
    });

    fireEvent.click(screen.getByRole('button', { name: /Confirm & Delete/i }));
    await waitFor(() => {
      expect(mockApprove).toHaveBeenCalledWith(
        expect.objectContaining({ requestRecord: req, ownerUid: 'personA' })
      );
    });
  });

  it('grants report, adherence, refill, and medicine viewing permissions strictly when the other owner grants them', () => {
    const connWithReports = {
      ownerId: 'personB',
      ownerName: 'Person B',
      granteeId: 'personA',
      granteeName: 'Person A',
      accessStatus: 'active',
      permissions: {
        viewMedicines: true,
        viewMedicineSchedules: true,
        viewAdherenceStats: true,
        viewReminderHistory: true,
        viewRefillInfo: true,
        exportReports: true,
      },
    };

    const forA = buildMutualFamilyMembers({
      activeIncoming: [],
      activeOutgoing: [connWithReports],
      currentUid: 'personA',
    });
    expect(forA[0].canViewReports).toBe(true);
    expect(forA[0].canViewMedicines).toBe(true);
    expect(forA[0].canViewRefills).toBe(true);
    expect(forA[0].canExportReports).toBe(true);

    // When report & medicine permissions are turned off by Person B, access is immediately denied for Person A
    const restricted = buildMutualFamilyMembers({
      activeIncoming: [],
      activeOutgoing: [
        {
          ...connWithReports,
          permissions: {
            viewMedicines: false,
            viewMedicineSchedules: false,
            viewAdherenceStats: false,
            viewReminderHistory: false,
            viewRefillInfo: false,
            exportReports: false,
          },
        },
      ],
      currentUid: 'personA',
    });
    expect(restricted[0].canViewReports).toBe(false);
    expect(restricted[0].canViewMedicines).toBe(false);
    expect(restricted[0].canExportReports).toBe(false);
  });

  it('auto-selects reminder times from Wake-up, Lunch, Dinner, and Sleeping defaults based on Prescribed Frequency', () => {
    const customRoutine = {
      wakeUpTime: '06:30',
      lunchTime: '12:30',
      dinnerTime: '19:00',
      sleepTime: '22:30',
    };

    expect(getAutoTimesForFrequency('Once daily', DEFAULT_ROUTINE_TIMES)).toEqual(['07:00']);
    expect(getAutoTimesForFrequency('Twice daily', DEFAULT_ROUTINE_TIMES)).toEqual([
      '07:00',
      '19:30',
    ]);
    expect(getAutoTimesForFrequency('Three times daily', customRoutine)).toEqual([
      '06:30',
      '12:30',
      '19:00',
    ]);
    expect(getAutoTimesForFrequency('Four times daily', customRoutine)).toEqual([
      '06:30',
      '12:30',
      '19:00',
      '22:30',
    ]);
    expect(getAutoTimesForFrequency('Every 8 hours', customRoutine)).toEqual([
      '06:30',
      '14:30',
      '22:30',
    ]);
    expect(getAutoTimesForFrequency('Every 12 hours', customRoutine)).toEqual(['06:30', '18:30']);

    expect(matchRoutineSlotLabel('06:30', customRoutine)).toBe('Wake-up');
    expect(matchRoutineSlotLabel('12:30', customRoutine)).toBe('Lunch');
    expect(matchRoutineSlotLabel('19:00', customRoutine)).toBe('Dinner');
    expect(matchRoutineSlotLabel('22:30', customRoutine)).toBe('Sleeping');
  });

  it('updates MedicineForm administration times automatically when changing Prescribed Frequency and tapping routine chips', () => {
    render(<MedicineForm onSubmit={vi.fn()} />);

    // Default Once daily -> Wake-up (07:00)
    expect(screen.getByLabelText('Administration time 1')).toHaveValue('07:00');

    // Switch to Three times daily -> Wake-up, Lunch, Dinner
    fireEvent.change(screen.getByLabelText(/Prescribed Frequency/i), {
      target: { value: 'Three times daily' },
    });
    expect(screen.getByLabelText('Administration time 1')).toHaveValue('07:00');
    expect(screen.getByLabelText('Administration time 2')).toHaveValue('13:00');
    expect(screen.getByLabelText('Administration time 3')).toHaveValue('19:30');

    // Switch to Four times daily -> adds Sleeping (22:00)
    fireEvent.change(screen.getByLabelText(/Prescribed Frequency/i), {
      target: { value: 'Four times daily' },
    });
    expect(screen.getByLabelText('Administration time 4')).toHaveValue('22:00');

    // Tap Sleeping chip to toggle it off
    fireEvent.click(screen.getByRole('button', { name: /Sleeping/i }));
    expect(screen.queryByLabelText('Administration time 4')).not.toBeInTheDocument();
  });
});
