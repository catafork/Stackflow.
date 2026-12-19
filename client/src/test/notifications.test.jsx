import { describe, expect, it } from 'vitest';
import {
  buildNotificationId,
  buildPrivacySafePushContent,
  DEFAULT_NOTIFICATION_PREFERENCES,
  groupNotificationsByDate,
  isNotificationEnabledForEvent,
  sanitizeNotificationPreferences,
} from '../utils/notificationTypes';

describe('Module 3: Centralized Notification System, Preferences & Privacy Previews', () => {
  it('defaults to privacy-safe push previews and sanitizes all 8 category preferences', () => {
    expect(DEFAULT_NOTIFICATION_PREFERENCES.hideSensitivePushPreviews).toBe(true);
    const cleaned = sanitizeNotificationPreferences({ familyUpdates: false, unknownKey: true });
    expect(cleaned.familyUpdates).toBe(false);
    expect(cleaned.medicineReminders).toBe(true);
    expect(cleaned.messageNotifications).toBe(true);
    expect(cleaned.unknownKey).toBeUndefined();
  });

  it('evaluates user notification preferences across every category including Category 9 messages', () => {
    const prefs = sanitizeNotificationPreferences({
      medicineReminders: true,
      missedMedicineAlerts: false,
      familyUpdates: false,
      connectionRequests: true,
      medicineScheduleUpdates: true,
      prescriptionUpdates: false,
      permissionChanges: false,
      messageNotifications: true,
    });

    expect(isNotificationEnabledForEvent('reminder_due', 'medicine', prefs)).toBe(true);
    expect(isNotificationEnabledForEvent('reminder_missed', 'medicine', prefs)).toBe(false);
    expect(isNotificationEnabledForEvent('family_medicine_taken', 'family', prefs)).toBe(false);
    expect(isNotificationEnabledForEvent('connection_request', 'connection', prefs)).toBe(true);
    expect(isNotificationEnabledForEvent('permission_updated', 'connection', prefs)).toBe(false);
    expect(isNotificationEnabledForEvent('schedule_updated', 'medicine_update', prefs)).toBe(true);
    expect(isNotificationEnabledForEvent('prescription_uploaded', 'medicine_update', prefs)).toBe(
      false
    );
    expect(isNotificationEnabledForEvent('new_message', 'message', prefs)).toBe(true);
  });

  it('redacts sensitive medicine names in lock-screen push previews by default', () => {
    const redacted = buildPrivacySafePushContent({
      title: 'Medicine Reminder: Metformin 500mg',
      message: 'Take 1 tablet Metformin HCl for blood sugar',
      category: 'medicine',
      eventType: 'reminder_due',
      hideSensitivePushPreviews: true,
    });
    expect(redacted.title).not.toMatch(/Metformin/i);
    expect(redacted.body).not.toMatch(/Metformin/i);

    const detailed = buildPrivacySafePushContent({
      title: 'Medicine Reminder: Metformin 500mg',
      message: 'Take 1 tablet Metformin HCl',
      category: 'medicine',
      eventType: 'reminder_due',
      hideSensitivePushPreviews: false,
    });
    expect(detailed.title).toContain('Metformin');
  });

  it('produces deterministic duplicate-preventing IDs and groups notifications by date', () => {
    const id1 = buildNotificationId('userA', 'conn_req_userA_userB');
    const id2 = buildNotificationId('userA', 'conn_req_userA_userB');
    expect(id1).toBe(id2);

    const nowMs = Date.parse('2026-12-19T12:00:00.000Z');
    const groups = groupNotificationsByDate(
      [
        { id: 'n1', title: 'Today Item', createdAt: nowMs - 1000 },
        { id: 'n2', title: 'Yesterday Item', createdAt: nowMs - 86400000 },
        { id: 'n3', title: 'Older Item', createdAt: nowMs - 5 * 86400000 },
      ],
      nowMs
    );

    expect(groups.map((g) => g.label)).toEqual(['Today', 'Yesterday', expect.any(String)]);
    expect(groups[0].items).toHaveLength(1);
    expect(groups[1].items).toHaveLength(1);
  });
});
