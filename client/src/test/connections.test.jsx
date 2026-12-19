import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PermissionMatrix } from '../components/connections/PermissionMatrix';
import { classifyInviteStatus } from '../services/userService';
import {
  DEFAULT_APPROVAL_PERMISSIONS,
  EMPTY_PERMISSIONS,
  PERMISSION_KEYS,
  sanitizePermissions,
} from '../utils/validation';

describe('Module 1: Family Connections, Least-Privilege Permissions & Invitations', () => {
  it('enforces least-privilege defaults across all 19 permission scopes', () => {
    expect(PERMISSION_KEYS).toHaveLength(19);
    expect(sanitizePermissions(null)).toEqual(EMPTY_PERMISSIONS);

    // Least-privilege approval default: only viewBasicInfo starts true
    expect(DEFAULT_APPROVAL_PERMISSIONS.viewBasicInfo).toBe(true);
    expect(DEFAULT_APPROVAL_PERMISSIONS.viewMedicines).toBe(false);
    expect(DEFAULT_APPROVAL_PERMISSIONS.viewReminderHistory).toBe(false);
    expect(DEFAULT_APPROVAL_PERMISSIONS.viewAdherenceStats).toBe(false);
    expect(DEFAULT_APPROVAL_PERMISSIONS.receiveCareUpdates).toBe(false);
    expect(DEFAULT_APPROVAL_PERMISSIONS.editMedicines).toBe(false);
    expect(DEFAULT_APPROVAL_PERMISSIONS.managePrescriptions).toBe(false);
    expect(DEFAULT_APPROVAL_PERMISSIONS.editProfile).toBe(false);
    expect(DEFAULT_APPROVAL_PERMISSIONS.recordReminders).toBe(false);
    expect(DEFAULT_APPROVAL_PERMISSIONS.manageRefills).toBe(false);
    expect(DEFAULT_APPROVAL_PERMISSIONS.exportReports).toBe(false);
    expect(DEFAULT_APPROVAL_PERMISSIONS.viewMedicalReports).toBe(false);
    expect(DEFAULT_APPROVAL_PERMISSIONS.uploadMedicalReports).toBe(false);
  });

  it('classifies invitation codes accurately by expiration, usage limit, and active flag', () => {
    const now = Date.parse('2026-12-19T12:00:00Z');
    expect(
      classifyInviteStatus(
        { active: true, maxUses: 3, usesCount: 1, expiresAt: new Date(now + 3600000) },
        now
      )
    ).toBe('active');
    expect(
      classifyInviteStatus(
        { active: true, maxUses: 1, usesCount: 1, expiresAt: new Date(now + 3600000) },
        now
      )
    ).toBe('used');
    expect(
      classifyInviteStatus(
        { active: true, maxUses: 5, usesCount: 0, expiresAt: new Date(now - 1000) },
        now
      )
    ).toBe('expired');
    expect(
      classifyInviteStatus(
        { active: false, maxUses: 5, usesCount: 0, expiresAt: new Date(now + 3600000) },
        now
      )
    ).toBe('revoked');
  });

  it('displays clear Allowed and Denied states for selective connected-user permissions', () => {
    render(
      <PermissionMatrix
        permissions={{
          viewMedicineSchedules: true,
          viewReminderHistory: true,
          editMedicines: false,
          managePrescriptions: false,
        }}
        showDenied
      />
    );

    expect(screen.getByText(/Allowed · Show my Medicines/i)).toBeInTheDocument();
    expect(screen.getByText(/Allowed · View Reports & History/i)).toBeInTheDocument();
    expect(screen.getByText(/Denied · Add & Edit Medicines/i)).toBeInTheDocument();
    expect(screen.getByText(/Denied · Medical Reports & AI OCR/i)).toBeInTheDocument();
  });

  it('enables logical read prerequisites when toggling write scopes and supports Family Monitor preset', () => {
    const onChange = vi.fn();
    render(
      <PermissionMatrix
        permissions={{ ...EMPTY_PERMISSIONS }}
        editable
        onChange={onChange}
      />
    );

    fireEvent.click(screen.getByLabelText(/add & edit medicines/i));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        viewMedicines: true,
        viewMedicineSchedules: true,
        viewPrescriptions: true,
        editMedicines: true,
        managePrescriptions: true,
      })
    );

    fireEvent.click(screen.getByRole('button', { name: /family monitor preset/i }));
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        viewBasicInfo: true,
        viewMedicines: true,
        viewMedicineSchedules: true,
        viewReminderStatuses: true,
        viewReminderHistory: true,
        viewAdherenceStats: true,
        receiveCareUpdates: true,
        editMedicines: false,
        recordReminders: false,
      })
    );
  });
});
