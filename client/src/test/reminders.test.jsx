import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../services/notificationService', () => ({
  getBrowserNotificationStatus: () => ({ supported: true, permission: 'default' }),
  hasFcmVapidKey: () => false,
  listUserNotificationTokens: vi.fn().mockResolvedValue([]),
  registerFcmDeviceToken: vi.fn().mockResolvedValue({
    mode: 'browser_only',
    permission: 'granted',
    tokenId: null,
    message: 'Enabled',
  }),
  removeNotificationToken: vi.fn().mockResolvedValue(undefined),
}));

import { ReminderCard } from '../components/reminders/ReminderCard';
import { ReminderPreferencesForm } from '../components/reminders/ReminderPreferencesForm';
import {
  buildReminderId,
  categorizeRemindersForDashboard,
  computeEffectiveReminderStatus,
  computeExpectedReminders,
  doesScheduleMatchDate,
  localDateTimeToUtcDate,
  sanitizeReminderPreferences,
} from '../utils/reminderEngine';

const ACTIVE_MED_A = {
  docId: 'MED-2026-AAA111',
  medicineId: 'MED-2026-AAA111',
  patientId: 'user-a',
  medicineName: 'Metformin HCl',
  strength: '500 mg',
  dosageInstructions: 'Take 1 tablet with meals',
  administrationRoute: 'Oral',
  frequency: 'Twice daily',
  startDate: '2026-12-01',
  endDate: '2026-12-31',
  status: 'active',
};

const ACTIVE_MED_B = {
  docId: 'MED-2026-BBB222',
  medicineId: 'MED-2026-BBB222',
  patientId: 'user-a',
  medicineName: 'Vitamin D3',
  strength: '1000 IU',
  dosageInstructions: 'Take 1 softgel with breakfast',
  administrationRoute: 'Oral',
  frequency: 'Weekly',
  startDate: '2026-12-01',
  endDate: '',
  status: 'active',
};

const DISCONTINUED_MED = {
  ...ACTIVE_MED_A,
  docId: 'MED-2026-CCC333',
  medicineId: 'MED-2026-CCC333',
  medicineName: 'Old Antibiotic',
  status: 'discontinued',
};

describe('Category 5 Reminder Generation, Timezones, Frequencies & Status Rules', () => {
  it('converts local dates/times accurately across UTC, DST, and fractional timezones (Asia/Kathmandu)', () => {
    // Asia/Kathmandu is UTC+05:45 -> 08:00 local == 02:15 UTC
    const ktmUtc = localDateTimeToUtcDate('2026-12-19', '08:00', 'Asia/Kathmandu');
    expect(ktmUtc.toISOString()).toBe('2026-12-19T02:15:00.000Z');

    // America/New_York in winter (EST UTC-5) -> 09:00 local == 14:00 UTC
    const nyWinter = localDateTimeToUtcDate('2026-12-19', '09:00', 'America/New_York');
    expect(nyWinter.toISOString()).toBe('2026-12-19T14:00:00.000Z');
  });

  it('respects start/end dates, daily, weekly, specific days, custom intervals, and discontinued status', () => {
    const dailySch = {
      scheduleId: 'SCH-DAILY',
      medicineId: 'MED-2026-AAA111',
      patientId: 'user-a',
      frequency: 'Twice daily',
      scheduledTimes: ['08:00', '20:00'],
      startDate: '2026-12-05',
      endDate: '2026-12-20',
      timezone: 'UTC',
      status: 'active',
    };
    expect(doesScheduleMatchDate(dailySch, ACTIVE_MED_A, '2026-12-04')).toBe(false);
    expect(doesScheduleMatchDate(dailySch, ACTIVE_MED_A, '2026-12-19')).toBe(true);
    expect(doesScheduleMatchDate(dailySch, ACTIVE_MED_A, '2026-12-21')).toBe(false);
    expect(doesScheduleMatchDate(dailySch, DISCONTINUED_MED, '2026-12-19')).toBe(false);

    // Specific days (2026-12-19 is Saturday)
    const specSch = {
      ...dailySch,
      frequency: 'Specific days',
      daysOfWeek: ['Mon', 'Wed', 'Sat'],
    };
    expect(doesScheduleMatchDate(specSch, ACTIVE_MED_A, '2026-12-19')).toBe(true); // Sat
    expect(doesScheduleMatchDate(specSch, ACTIVE_MED_A, '2026-12-20')).toBe(false); // Sun

    // Weekly anchored to 2026-12-01 (Tuesday) -> 2026-12-15 is Tuesday, 2026-12-19 is Saturday
    const weeklySch = {
      scheduleId: 'SCH-WEEKLY',
      medicineId: 'MED-2026-BBB222',
      patientId: 'user-a',
      frequency: 'Weekly',
      scheduledTimes: ['08:00'],
      startDate: '2026-12-01',
      endDate: '',
      timezone: 'UTC',
      status: 'active',
    };
    expect(doesScheduleMatchDate(weeklySch, ACTIVE_MED_B, '2026-12-15')).toBe(true);
    expect(doesScheduleMatchDate(weeklySch, ACTIVE_MED_B, '2026-12-19')).toBe(false);

    // Custom: Every other day starting 2026-12-15 -> 15, 17, 19 match; 16, 18 do not
    const customSch = {
      ...dailySch,
      frequency: 'Custom',
      customFrequency: 'Every other day',
      startDate: '2026-12-15',
      endDate: '2026-12-30',
    };
    expect(doesScheduleMatchDate(customSch, ACTIVE_MED_A, '2026-12-15')).toBe(true);
    expect(doesScheduleMatchDate(customSch, ACTIVE_MED_A, '2026-12-16')).toBe(false);
    expect(doesScheduleMatchDate(customSch, ACTIVE_MED_A, '2026-12-17')).toBe(true);
    expect(doesScheduleMatchDate(customSch, ACTIVE_MED_A, '2026-12-19')).toBe(true);
  });

  it('resets daily medicine status after midnight (12:00 AM) and fires due notifications again at set times', () => {
    const xyzMed = {
      docId: 'MED-XYZ',
      medicineId: 'MED-XYZ',
      patientId: 'person-a',
      medicineName: 'xyz',
      strength: '500 mg',
      dosageInstructions: '1 tablet daily',
      frequency: 'Twice daily',
      startDate: '2026-12-01',
      endDate: '',
      status: 'active',
    };
    const xyzSch = {
      scheduleId: 'SCH-XYZ',
      medicineId: 'MED-XYZ',
      patientId: 'person-a',
      frequency: 'Twice daily',
      scheduledTimes: ['08:00', '20:00'],
      daysOfWeek: [],
      startDate: '2026-12-01',
      endDate: '',
      timezone: 'UTC',
      status: 'active',
    };
    const medMap = { 'MED-XYZ': xyzMed };

    // Day 1 (Dec 19) doses already marked Taken
    const day1Taken = [
      {
        reminderId: 'SCH-XYZ_2026-12-19_0800',
        medicineId: 'MED-XYZ',
        scheduleId: 'SCH-XYZ',
        localDate: '2026-12-19',
        scheduledTime: '08:00',
        scheduledAt: new Date('2026-12-19T08:00:00.000Z'),
        status: 'taken',
      },
      {
        reminderId: 'SCH-XYZ_2026-12-19_2000',
        medicineId: 'MED-XYZ',
        scheduleId: 'SCH-XYZ',
        localDate: '2026-12-19',
        scheduledTime: '20:00',
        scheduledAt: new Date('2026-12-19T20:00:00.000Z'),
        status: 'taken',
      },
    ];

    // Right after midnight (12:00:05 AM on Dec 20)
    const afterMidnightMs = Date.parse('2026-12-20T00:00:05.000Z');
    const day2Generated = computeExpectedReminders({
      schedules: [xyzSch],
      medicineMap: medMap,
      defaultTimezone: 'UTC',
      nowMs: afterMidnightMs,
      daysAhead: 1,
    });
    const dec20Reminders = day2Generated
      .filter((r) => r.localDate === '2026-12-20')
      .map((r) => ({ ...r, status: r.initialStatus, scheduledAt: r.scheduledAtDate }));

    expect(dec20Reminders).toHaveLength(2);
    expect(dec20Reminders[0].reminderId).toBe('SCH-XYZ_2026-12-20_0800');
    expect(dec20Reminders[0].status).toBe('upcoming');
    expect(dec20Reminders[1].reminderId).toBe('SCH-XYZ_2026-12-20_2000');
    expect(dec20Reminders[1].status).toBe('upcoming');

    // Dashboard filtered for Dec 20 shows fresh 0/2 reset while Day 1 stays preserved in history
    const allReminders = [...day1Taken, ...dec20Reminders];
    const dashAfterMidnight = categorizeRemindersForDashboard(allReminders, {
      nowMs: afterMidnightMs,
      filterLocalDate: '2026-12-20',
    });
    expect(dashAfterMidnight.stats.total).toBe(2);
    expect(dashAfterMidnight.stats.taken).toBe(0);
    expect(dashAfterMidnight.upcoming).toHaveLength(2);

    // At 08:00 AM on Dec 20, the reset reminder becomes Due again so notification fires!
    const at8AmDec20 = Date.parse('2026-12-20T08:00:00.000Z');
    const dashAt8Am = categorizeRemindersForDashboard(allReminders, {
      nowMs: at8AmDec20,
      filterLocalDate: '2026-12-20',
    });
    expect(dashAt8Am.dueNow).toHaveLength(1);
    expect(dashAt8Am.dueNow[0].reminderId).toBe('SCH-XYZ_2026-12-20_0800');
    expect(dashAt8Am.dueNow[0].effectiveStatus).toBe('due');
  });

  it('generates duplicate-free reminders for multiple medicines, multiple times/day, and excludes stopped meds', () => {
    const nowMs = Date.parse('2026-12-19T10:00:00.000Z');
    const schedules = [
      {
        scheduleId: 'SCH-1',
        medicineId: 'MED-2026-AAA111',
        patientId: 'user-a',
        frequency: 'Twice daily',
        scheduledTimes: ['08:00', '20:00', '08:00'], // duplicate time should deduplicate
        startDate: '2026-12-01',
        endDate: '2026-12-31',
        timezone: 'UTC',
        status: 'active',
      },
      {
        scheduleId: 'SCH-2',
        medicineId: 'MED-2026-BBB222',
        patientId: 'user-a',
        frequency: 'Once daily',
        scheduledTimes: ['09:30'], // same day, different medicine & time -> Due now at 10:00 UTC
        startDate: '2026-12-01',
        endDate: '',
        timezone: 'UTC',
        status: 'active',
      },
      {
        scheduleId: 'SCH-STOP',
        medicineId: 'MED-2026-CCC333', // discontinued medicine
        patientId: 'user-a',
        frequency: 'Once daily',
        scheduledTimes: ['12:00'],
        startDate: '2026-12-01',
        endDate: '',
        timezone: 'UTC',
        status: 'active',
      },
    ];

    const medicineMap = {
      'MED-2026-AAA111': ACTIVE_MED_A,
      'MED-2026-BBB222': ACTIVE_MED_B,
      'MED-2026-CCC333': DISCONTINUED_MED,
    };

    const generated = computeExpectedReminders({
      schedules,
      medicineMap,
      defaultTimezone: 'UTC',
      missedWindowMinutes: 60,
      nowMs,
      daysBack: 0,
      daysAhead: 0,
    });

    expect(generated).toHaveLength(3);
    expect(generated.map((r) => r.reminderId)).toEqual([
      buildReminderId('SCH-1', '2026-12-19', '08:00'),
      buildReminderId('SCH-2', '2026-12-19', '09:30'),
      buildReminderId('SCH-1', '2026-12-19', '20:00'),
    ]);
    // 08:00 -> missed (2h past with 60m window), 09:30 -> due (30m past), 20:00 -> upcoming
    expect(generated[0].initialStatus).toBe('missed');
    expect(generated[1].initialStatus).toBe('due');
    expect(generated[2].initialStatus).toBe('upcoming');
  });

  it('transitions statuses accurately (upcoming -> due -> snoozed -> due -> missed) without ever auto-marking Taken', () => {
    const baseAt = Date.parse('2026-12-19T08:00:00.000Z');
    const rem = { status: 'upcoming', scheduledAt: baseAt };

    expect(computeEffectiveReminderStatus(rem, { nowMs: baseAt - 60000, missedWindowMinutes: 60 })).toBe('upcoming');
    expect(computeEffectiveReminderStatus(rem, { nowMs: baseAt + 5 * 60000, missedWindowMinutes: 60 })).toBe('due');
    expect(computeEffectiveReminderStatus(rem, { nowMs: baseAt + 61 * 60000, missedWindowMinutes: 60 })).toBe('missed');

    const snoozedRem = {
      status: 'snoozed',
      scheduledAt: baseAt,
      snoozedUntil: baseAt + 15 * 60000,
    };
    expect(computeEffectiveReminderStatus(snoozedRem, { nowMs: baseAt + 10 * 60000, missedWindowMinutes: 60 })).toBe('snoozed');
    expect(computeEffectiveReminderStatus(snoozedRem, { nowMs: baseAt + 20 * 60000, missedWindowMinutes: 60 })).toBe('due');
    expect(computeEffectiveReminderStatus(snoozedRem, { nowMs: baseAt + 80 * 60000, missedWindowMinutes: 60 })).toBe('missed');

    // Terminal states stay preserved
    expect(computeEffectiveReminderStatus({ status: 'taken', scheduledAt: baseAt }, { nowMs: baseAt + 99999999 })).toBe('taken');
    expect(computeEffectiveReminderStatus({ status: 'skipped', scheduledAt: baseAt }, { nowMs: baseAt + 99999999 })).toBe('skipped');
  });

  it('categorizes reminders into Overdue, Due Now, Upcoming, and Completed with accurate stats', () => {
    const nowMs = Date.parse('2026-12-19T10:00:00.000Z');
    const items = [
      { reminderId: 'r1', localDate: '2026-12-19', scheduledTime: '08:00', scheduledAt: Date.parse('2026-12-19T08:00:00.000Z'), status: 'taken', takenAt: Date.parse('2026-12-19T08:05:00.000Z') },
      { reminderId: 'r2', localDate: '2026-12-19', scheduledTime: '08:30', scheduledAt: Date.parse('2026-12-19T08:30:00.000Z'), status: 'upcoming' }, // missed (>60m)
      { reminderId: 'r3', localDate: '2026-12-19', scheduledTime: '09:55', scheduledAt: Date.parse('2026-12-19T09:55:00.000Z'), status: 'due' }, // dueNow (5m past)
      { reminderId: 'r4', localDate: '2026-12-19', scheduledTime: '14:00', scheduledAt: Date.parse('2026-12-19T14:00:00.000Z'), status: 'upcoming' }, // upcoming
      { reminderId: 'r5', localDate: '2026-12-19', scheduledTime: '09:00', scheduledAt: Date.parse('2026-12-19T09:00:00.000Z'), status: 'skipped', skippedAt: Date.parse('2026-12-19T09:02:00.000Z') },
    ];

    const res = categorizeRemindersForDashboard(items, {
      nowMs,
      dueGraceMinutes: 15,
      missedWindowMinutes: 60,
      filterLocalDate: '2026-12-19',
    });

    expect(res.overdue).toHaveLength(1);
    expect(res.dueNow).toHaveLength(1);
    expect(res.upcoming).toHaveLength(1);
    expect(res.completed).toHaveLength(2);
    expect(res.stats).toMatchObject({
      total: 5,
      taken: 1,
      skipped: 1,
      missed: 1,
      remaining: 2,
    });
    expect(res.nextUpcoming?.reminderId).toBe('r3');
  });
});

describe('Category 5 UI Components (ReminderCard & Preferences)', () => {
  it('supports Taken, Skipped with reason, and Snooze on ReminderCard, and hides controls when canRecord=false', async () => {
    const onTaken = vi.fn();
    const onSkipped = vi.fn();
    const onSnooze = vi.fn();

    const reminder = {
      reminderId: 'SCH-1_2026-12-19_0800',
      medicineId: 'MED-2026-AAA111',
      scheduleId: 'SCH-1',
      localDate: '2026-12-19',
      scheduledTime: '08:00',
      scheduledAt: Date.parse('2026-12-19T08:00:00.000Z'),
      timezone: 'UTC',
      status: 'due',
      effectiveStatus: 'due',
      snoozeCount: 0,
    };

    const { rerender } = render(
      <MemoryRouter>
        <ReminderCard
          reminder={reminder}
          medicine={ACTIVE_MED_A}
          preferences={sanitizeReminderPreferences({ snoozeDurationMinutes: 10, maxSnoozeAttempts: 3 })}
          canRecord
          onTaken={onTaken}
          onSkipped={onSkipped}
          onSnooze={onSnooze}
        />
      </MemoryRouter>
    );

    expect(screen.getByText(/Metformin HCl \(500 mg\)/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^taken$/i }));
    expect(onTaken).toHaveBeenCalledTimes(1);

    fireEvent.change(screen.getByLabelText(/snooze duration/i), { target: { value: '15' } });
    fireEvent.click(screen.getByRole('button', { name: /^snooze$/i }));
    expect(onSnooze).toHaveBeenCalledWith(reminder, 15);

    fireEvent.click(screen.getByRole('button', { name: /^skipped$/i }));
    fireEvent.change(screen.getByLabelText(/reason for skipping/i), {
      target: { value: 'Fasting for blood test' },
    });
    fireEvent.click(screen.getByRole('button', { name: /confirm skipped/i }));
    await waitFor(() => expect(onSkipped).toHaveBeenCalledWith(reminder, 'Fasting for blood test'));

    // Connected user WITHOUT recordReminders permission must not see action buttons
    rerender(
      <MemoryRouter>
        <ReminderCard
          reminder={reminder}
          medicine={ACTIVE_MED_A}
          preferences={sanitizeReminderPreferences({})}
          canRecord={false}
        />
      </MemoryRouter>
    );
    expect(screen.queryByRole('button', { name: /^taken$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^skipped$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^snooze$/i })).not.toBeInTheDocument();
  });

  it('saves configured snooze duration, max attempts, sound, and timezone in ReminderPreferencesForm', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <ReminderPreferencesForm
        userId="user-a"
        preferences={sanitizeReminderPreferences({ timezone: 'UTC' }, 'UTC')}
        onSave={onSave}
      />
    );

    expect(screen.getByText(/web platform notice/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/default snooze duration/i), { target: { value: '15' } });
    fireEvent.change(screen.getByLabelText(/maximum snooze attempts/i), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText(/alarm sound tone/i), { target: { value: 'clear_bell' } });
    fireEvent.click(screen.getByRole('button', { name: /save reminder preferences/i }));

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0]).toMatchObject({
      snoozeDurationMinutes: 15,
      maxSnoozeAttempts: 2,
      soundTone: 'clear_bell',
    });
  });
});
