import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DeletionRequestsBanner } from '../components/medicines/DeletionRequestsBanner';
import { buildMutualFamilyMembers } from '../utils/familyConnections';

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
  it('lets both Person A (incoming) and Person B (outgoing) add medicines for each other when connected', () => {
    const connAB = {
      ownerId: 'personA',
      ownerName: 'Person A',
      granteeId: 'personB',
      granteeName: 'Person B',
      accessStatus: 'active',
      permissions: { viewMedicines: true, editMedicines: true, sendMessages: true },
    };

    // Person A's view (connAB is activeIncoming for A)
    const membersForA = buildMutualFamilyMembers({
      activeIncoming: [connAB],
      activeOutgoing: [],
      currentUid: 'personA',
    });
    expect(membersForA).toHaveLength(1);
    expect(membersForA[0].uid).toBe('personB');
    expect(membersForA[0].canEditMedicines).toBe(true);
    expect(membersForA[0].canViewMedicines).toBe(true);

    // Person B's view (connAB is activeOutgoing for B)
    const membersForB = buildMutualFamilyMembers({
      activeIncoming: [],
      activeOutgoing: [connAB],
      currentUid: 'personB',
    });
    expect(membersForB).toHaveLength(1);
    expect(membersForB[0].uid).toBe('personA');
    expect(membersForB[0].canEditMedicines).toBe(true);
    expect(membersForB[0].canViewMedicines).toBe(true);

    // When editMedicines is revoked/disabled, neither can edit
    const viewOnlyForA = buildMutualFamilyMembers({
      activeIncoming: [{ ...connAB, permissions: { viewMedicines: true, editMedicines: false } }],
      activeOutgoing: [],
      currentUid: 'personA',
    });
    expect(viewOnlyForA[0].canEditMedicines).toBe(false);
    expect(viewOnlyForA[0].canViewMedicines).toBe(true);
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
});
