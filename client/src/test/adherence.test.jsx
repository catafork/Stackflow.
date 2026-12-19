import { describe, expect, it } from 'vitest';
import {
  computeAdherenceReport,
  computeCompletionStats,
  computeDailyHistory,
  computeMonthlyHistory,
  computeWeeklyHistory,
  getCompletionIndicatorLevel,
} from '../utils/adherenceEngine';

const MEDICINE_MAP = {
  'MED-1': {
    medicineId: 'MED-1',
    medicineName: 'Metformin HCl',
    strength: '500 mg',
    dosageInstructions: 'Take 1 tablet with meals',
    status: 'active',
  },
  'MED-OLD': {
    medicineId: 'MED-OLD',
    medicineName: 'Amoxicillin',
    strength: '250 mg',
    dosageInstructions: 'Take 1 capsule',
    status: 'discontinued',
  },
};

const NOW_MS = Date.parse('2026-12-19T14:00:00.000Z');

const SAMPLE_REMINDERS = [
  {
    reminderId: 'r1',
    medicineId: 'MED-1',
    localDate: '2026-12-19',
    scheduledTime: '08:00',
    scheduledAt: Date.parse('2026-12-19T08:00:00.000Z'),
    status: 'taken',
    takenAt: Date.parse('2026-12-19T08:05:00.000Z'),
  },
  {
    reminderId: 'r2',
    medicineId: 'MED-1',
    localDate: '2026-12-19',
    scheduledTime: '12:00',
    scheduledAt: Date.parse('2026-12-19T12:00:00.000Z'),
    status: 'skipped',
    skippedAt: Date.parse('2026-12-19T12:10:00.000Z'),
    skipReason: 'Fasting',
  },
  {
    reminderId: 'r3',
    medicineId: 'MED-OLD',
    localDate: '2026-12-19',
    scheduledTime: '10:00',
    scheduledAt: Date.parse('2026-12-19T10:00:00.000Z'),
    status: 'missed',
  },
  {
    // Future upcoming reminder — excluded from eligible denominator
    reminderId: 'r4',
    medicineId: 'MED-1',
    localDate: '2026-12-19',
    scheduledTime: '20:00',
    scheduledAt: Date.parse('2026-12-19T20:00:00.000Z'),
    status: 'upcoming',
  },
  {
    // Cancelled reminder — excluded completely
    reminderId: 'r5',
    medicineId: 'MED-1',
    localDate: '2026-12-19',
    scheduledTime: '15:00',
    scheduledAt: Date.parse('2026-12-19T15:00:00.000Z'),
    status: 'cancelled',
  },
  {
    // Earlier day in the same week & month
    reminderId: 'r6',
    medicineId: 'MED-1',
    localDate: '2026-12-17',
    scheduledTime: '08:00',
    scheduledAt: Date.parse('2026-12-17T08:00:00.000Z'),
    status: 'taken',
    takenAt: Date.parse('2026-12-17T08:02:00.000Z'),
  },
];

describe('Module 2: Medicine Tracking, Daily/Weekly/Monthly History & Adherence Engine', () => {
  it('computes Completion Percentage = (Taken / Eligible) * 100 excluding cancelled and future doses', () => {
    const todayOnly = SAMPLE_REMINDERS.filter((r) => r.localDate === '2026-12-19');
    const stats = computeCompletionStats(todayOnly, { nowMs: NOW_MS, missedWindowMinutes: 60 });

    // r1 (taken), r2 (skipped), r3 (missed) => 3 eligible; r4 upcoming => remaining; r5 cancelled => ignored
    expect(stats).toEqual({
      totalScheduled: 4,
      eligibleCount: 3,
      taken: 1,
      skipped: 1,
      missed: 1,
      remaining: 1,
      completionPercent: 33,
    });

    expect(getCompletionIndicatorLevel({ eligibleCount: 5, completionPercent: 85 })).toBe('high');
    expect(getCompletionIndicatorLevel({ eligibleCount: 5, completionPercent: 55 })).toBe('partial');
    expect(getCompletionIndicatorLevel({ eligibleCount: 5, completionPercent: 20 })).toBe('low');
    expect(getCompletionIndicatorLevel({ eligibleCount: 0, completionPercent: null })).toBe('none');
  });

  it('builds daily history while preserving discontinued medicines in historical records', () => {
    const daily = computeDailyHistory(SAMPLE_REMINDERS, MEDICINE_MAP, {
      localDate: '2026-12-19',
      nowMs: NOW_MS,
    });

    expect(daily.rows).toHaveLength(4);
    expect(daily.rows.some((r) => r.medicineId === 'MED-OLD' && r.medicineStatus === 'discontinued')).toBe(
      true
    );

    const med1Only = computeDailyHistory(SAMPLE_REMINDERS, MEDICINE_MAP, {
      localDate: '2026-12-19',
      medicineId: 'MED-1',
      nowMs: NOW_MS,
    });
    expect(med1Only.rows).toHaveLength(3);
    expect(med1Only.stats.completionPercent).toBe(50); // 1 taken / (1 taken + 1 skipped)
  });

  it('builds 7-day weekly history and per-medicine weekly statistics', () => {
    const weekly = computeWeeklyHistory(SAMPLE_REMINDERS, MEDICINE_MAP, {
      endDateIso: '2026-12-19',
      nowMs: NOW_MS,
    });

    expect(weekly.startDateIso).toBe('2026-12-13');
    expect(weekly.endDateIso).toBe('2026-12-19');
    expect(weekly.days).toHaveLength(7);
    // 2 taken / 4 eligible across week = 50%
    expect(weekly.stats.taken).toBe(2);
    expect(weekly.stats.eligibleCount).toBe(4);
    expect(weekly.stats.completionPercent).toBe(50);
    expect(weekly.medicineBreakdown).toHaveLength(2);
  });

  it('builds monthly calendar grid with leading weekday padding and accurate monthly stats', () => {
    // December 2026 starts on Tuesday (index 2 -> 2 padding cells + 31 days = 33 cells)
    const monthly = computeMonthlyHistory(SAMPLE_REMINDERS, MEDICINE_MAP, {
      year: 2026,
      month: 12,
      nowMs: NOW_MS,
    });

    expect(monthly.daysInMonth).toBe(31);
    expect(monthly.calendarCells.filter((c) => c.isPadding)).toHaveLength(2);
    expect(monthly.calendarCells.filter((c) => !c.isPadding)).toHaveLength(31);
    expect(monthly.stats.completionPercent).toBe(50);

    const dec17 = monthly.calendarCells.find((c) => c.localDate === '2026-12-17');
    expect(dec17?.indicator).toBe('high');
    expect(dec17?.stats.completionPercent).toBe(100);
  });

  it('builds overall adherence report separating skipped and missed summaries', () => {
    const report = computeAdherenceReport(SAMPLE_REMINDERS, MEDICINE_MAP, {
      todayIso: '2026-12-19',
      nowMs: NOW_MS,
    });

    expect(report.overall.completionPercent).toBe(50);
    expect(report.skippedSummary).toHaveLength(1);
    expect(report.skippedSummary[0].skipReason).toBe('Fasting');
    expect(report.missedSummary).toHaveLength(1);
    expect(report.missedSummary[0].medicineId).toBe('MED-OLD');
  });
});
