import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  AdherenceTrendLineChart,
  DailyActivityBarChart,
  RefillStatusChart,
  TakenSkippedMissedDoughnut,
} from '../components/analytics/AnalyticsCharts';
import { InventoryConfigForm } from '../components/refills/InventoryConfigForm';
import { RefillActionForm } from '../components/refills/RefillActionModal';
import {
  computeRangeAnalytics,
  resolveDateRangePreset,
} from '../utils/analyticsEngine';
import {
  buildRefillNotificationDedupeKey,
  computeInventoryProjection,
  shouldTriggerRefillNotification,
} from '../utils/refillEngine';
import {
  buildAuthorizedReportCsv,
  buildPrintableReportHtml,
} from '../utils/reportExport';

describe('Module 1 — Medicine Refill Engine & Estimation', () => {
  it('computes accurate estimated remaining days and run-out date from active schedules', () => {
    const med = {
      docId: 'MED-1',
      medicineId: 'MED-1',
      medicineName: 'Paracetamol',
      strength: '500 mg',
      frequency: 'Twice daily',
      status: 'active',
    };
    const schedules = [
      {
        medicineId: 'MED-1',
        frequency: 'Twice daily',
        scheduledTimes: ['08:00', '20:00'],
        status: 'active',
      },
    ];

    const proj = computeInventoryProjection({
      inventory: {
        availableQuantity: 20,
        unit: 'tablets',
        quantityPerDose: 1,
        thresholdType: 'days',
        thresholdDays: 5,
      },
      medicine: med,
      schedules,
      todayIso: '2026-12-19',
    });

    expect(proj.estimatedDailyConsumption).toBe(2);
    expect(proj.estimatedDaysRemaining).toBe(10);
    expect(proj.estimatedRunOutDate).toBe('2026-12-29');
    expect(proj.refillStatus).toBe('sufficient');
    expect(shouldTriggerRefillNotification(proj.refillStatus)).toBe(false);
  });

  it('handles every-other-day, weekly, quantity thresholds, out-of-stock, and PRN estimate_unavailable', () => {
    // Weekly 3x/week with 2 tablets/dose => (3/7)*2 = 0.86 tablets/day
    const weeklyProj = computeInventoryProjection({
      inventory: { availableQuantity: 6, unit: 'tablets', quantityPerDose: 2, thresholdType: 'days', thresholdDays: 5 },
      medicine: { docId: 'M-W', medicineId: 'M-W', status: 'active' },
      schedules: [
        { medicineId: 'M-W', frequency: 'Weekly', daysOfWeek: ['Mon', 'Wed', 'Fri'], scheduledTimes: ['09:00'], status: 'active' },
      ],
      todayIso: '2026-12-19',
    });
    expect(weeklyProj.estimatedDailyConsumption).toBe(0.86);
    expect(weeklyProj.refillStatus).toBe('refill_soon');

    // Refill required when remaining <= threshold
    const reqProj = computeInventoryProjection({
      inventory: { availableQuantity: 8, unit: 'tablets', quantityPerDose: 1, thresholdType: 'days', thresholdDays: 5 },
      medicine: { docId: 'M-R', medicineId: 'M-R', status: 'active', frequency: 'Twice daily', administrationTimes: ['08:00', '20:00'] },
      schedules: [],
      todayIso: '2026-12-19',
    });
    expect(reqProj.estimatedDaysRemaining).toBe(4);
    expect(reqProj.refillStatus).toBe('refill_required');
    expect(shouldTriggerRefillNotification(reqProj.refillStatus)).toBe(true);

    // Out of stock
    const zeroProj = computeInventoryProjection({
      inventory: { availableQuantity: 0, unit: 'tablets', quantityPerDose: 1, thresholdType: 'quantity', thresholdQuantity: 5 },
      medicine: { docId: 'M-0', medicineId: 'M-0', status: 'active' },
      schedules: [],
      todayIso: '2026-12-19',
    });
    expect(zeroProj.refillStatus).toBe('out_of_stock');

    // PRN / As needed without manual estimate -> estimate_unavailable (never invents fake value)
    const prnProj = computeInventoryProjection({
      inventory: { availableQuantity: 15, unit: 'tablets', quantityPerDose: 1, thresholdType: 'days', thresholdDays: 5 },
      medicine: { docId: 'M-PRN', medicineId: 'M-PRN', status: 'active', frequency: 'As needed (PRN)' },
      schedules: [],
      todayIso: '2026-12-19',
    });
    expect(prnProj.estimatedDailyConsumption).toBeNull();
    expect(prnProj.estimatedDaysRemaining).toBeNull();
    expect(prnProj.estimatedRunOutDate).toBeNull();
    expect(prnProj.refillStatus).toBe('estimate_unavailable');
  });

  it('generates deterministic refill dedupe keys that reset only on a new refill date cycle', () => {
    const k1 = buildRefillNotificationDedupeKey({
      medicineId: 'MED-1',
      lastRefillDate: '2026-12-01',
      refillStatus: 'refill_required',
    });
    const k2 = buildRefillNotificationDedupeKey({
      medicineId: 'MED-1',
      lastRefillDate: '2026-12-01',
      refillStatus: 'refill_required',
    });
    const k3 = buildRefillNotificationDedupeKey({
      medicineId: 'MED-1',
      lastRefillDate: '2026-12-19',
      refillStatus: 'refill_required',
    });
    expect(k1).toBe(k2);
    expect(k3).not.toBe(k1);
  });
});

describe('Module 2 — Analytics Engine, Date Filters & Privacy-Safe Export', () => {
  it('resolves all date range presets accurately relative to timezone todayIso', () => {
    expect(resolveDateRangePreset('today', '2026-12-19')).toMatchObject({
      startDate: '2026-12-19',
      endDate: '2026-12-19',
    });
    expect(resolveDateRangePreset('yesterday', '2026-12-19')).toMatchObject({
      startDate: '2026-12-18',
      endDate: '2026-12-18',
    });
    expect(resolveDateRangePreset('this_week', '2026-12-19')).toMatchObject({
      startDate: '2026-12-13',
      endDate: '2026-12-19',
    });
    expect(resolveDateRangePreset('last_month', '2026-01-15')).toMatchObject({
      startDate: '2025-12-01',
      endDate: '2025-12-31',
    });
  });

  it('deduplicates reminders, computes exact adherence %, and enforces export permissions', () => {
    const nowMs = new Date('2026-12-19T18:00:00Z').getTime();
    const reminders = [
      { reminderId: 'r1', medicineId: 'm1', localDate: '2026-12-18', status: 'taken', scheduledAt: new Date('2026-12-18T08:00:00Z') },
      // Duplicate ID r1 should be deduplicated
      { reminderId: 'r1', medicineId: 'm1', localDate: '2026-12-18', status: 'taken', scheduledAt: new Date('2026-12-18T08:00:00Z') },
      { reminderId: 'r2', medicineId: 'm1', localDate: '2026-12-18', status: 'skipped', scheduledAt: new Date('2026-12-18T20:00:00Z') },
      { reminderId: 'r3', medicineId: 'm1', localDate: '2026-12-19', status: 'missed', scheduledAt: new Date('2026-12-19T08:00:00Z') },
      { reminderId: 'r4', medicineId: 'm1', localDate: '2026-12-19', status: 'taken', scheduledAt: new Date('2026-12-19T12:00:00Z') },
      // Future upcoming reminder must NOT inflate eligible denominator
      { reminderId: 'r5', medicineId: 'm1', localDate: '2026-12-19', status: 'upcoming', scheduledAt: new Date('2026-12-19T22:00:00Z') },
      // Cancelled reminder excluded completely
      { reminderId: 'r6', medicineId: 'm1', localDate: '2026-12-19', status: 'cancelled', scheduledAt: new Date('2026-12-19T10:00:00Z') },
    ];

    const analytics = computeRangeAnalytics({
      reminders,
      medicines: [
        { docId: 'm1', medicineId: 'm1', medicineName: 'Metformin', strength: '500 mg', status: 'active' },
        { docId: 'm2', medicineId: 'm2', medicineName: 'Antibiotic', strength: '250 mg', status: 'completed' },
      ],
      projectedInventory: [
        { medicineName: 'Metformin', availableQuantity: 4, unit: 'tablets', refillStatus: 'refill_required', estimatedDaysRemaining: 2, estimatedRunOutDate: '2026-12-21' },
      ],
      startDate: '2026-12-18',
      endDate: '2026-12-19',
      nowMs,
    });

    // Eligible: r1 (taken), r2 (skipped), r3 (missed), r4 (taken) => 2/4 = 50%
    expect(analytics.summary.taken).toBe(2);
    expect(analytics.summary.skipped).toBe(1);
    expect(analytics.summary.missed).toBe(1);
    expect(analytics.summary.eligibleCount).toBe(4);
    expect(analytics.summary.completionPercent).toBe(50);
    expect(analytics.medicineCounts.active).toBe(1);
    expect(analytics.medicineCounts.completed).toBe(1);
    expect(analytics.refillCounts.needingRefill).toBe(1);

    // Export strictly blocks unauthorized users
    expect(() =>
      buildAuthorizedReportCsv({
        analytics,
        permissions: { canExport: false, canViewAdherence: true, canViewRefills: true },
      })
    ).toThrow(/Export permission is required/);

    // Authorized CSV excludes refill section when canViewRefills is false
    const csvNoRefill = buildAuthorizedReportCsv({
      subjectName: 'Arsal',
      dateRangeLabel: '2026-12-18 to 2026-12-19',
      analytics,
      projectedInventory: [
        { medicineName: 'Metformin', availableQuantity: 4, unit: 'tablets', refillStatus: 'refill_required' },
      ],
      permissions: { canExport: true, canViewAdherence: true, canViewRefills: false },
    });
    expect(csvNoRefill).toContain('Metformin');
    expect(csvNoRefill).not.toContain('Refill & Inventory Summary');

    const html = buildPrintableReportHtml({
      subjectName: 'Arsal',
      dateRangeLabel: '2026-12-18 to 2026-12-19',
      analytics,
      projectedInventory: [],
      permissions: { canExport: true, canViewAdherence: true, canViewRefills: false },
    });
    expect(html).toContain('not medical diagnoses');
    expect(html).toContain('50%');
  });
});

describe('Refill Forms & Analytics Charts UI', () => {
  it('submits InventoryConfigForm with live estimate preview and RefillActionForm updates', () => {
    const onConfigSubmit = vi.fn();
    render(
      <InventoryConfigForm
        medicine={{ docId: 'm1', medicineName: 'Paracetamol', strength: '500 mg', frequency: 'Twice daily', status: 'active' }}
        schedules={[{ medicineId: 'm1', frequency: 'Twice daily', scheduledTimes: ['08:00', '20:00'], status: 'active' }]}
        todayIso="2026-12-19"
        onSubmit={onConfigSubmit}
        onCancel={vi.fn()}
      />
    );

    expect(screen.getByText(/Live Supply Estimate/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Start Tracking Inventory/i }));
    expect(onConfigSubmit).toHaveBeenCalled();

    const onRefill = vi.fn();
    render(
      <RefillActionForm
        mode="refill"
        item={{ medicineName: 'Paracetamol', availableQuantity: 5, unit: 'tablets' }}
        todayIso="2026-12-19"
        onSubmitRefill={onRefill}
        onSubmitAdjust={vi.fn()}
        onCancel={vi.fn()}
      />
    );
    expect(screen.getByText(/35 tablets/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Confirm Refill/i }));
    expect(onRefill).toHaveBeenCalledWith(expect.objectContaining({ quantityAdded: 30 }));
  });

  it('renders charts with real data and clean empty states without misleading visuals', () => {
    const { rerender } = render(
      <TakenSkippedMissedDoughnut taken={0} skipped={0} missed={0} completionPercent={null} />
    );
    expect(screen.getByText(/No resolved doses/i)).toBeInTheDocument();

    rerender(<TakenSkippedMissedDoughnut taken={8} skipped={1} missed={1} completionPercent={80} />);
    expect(screen.getByText('80%')).toBeInTheDocument();

    render(<DailyActivityBarChart dailySeries={[]} />);
    expect(screen.getByText(/Not enough daily activity data/i)).toBeInTheDocument();

    render(<AdherenceTrendLineChart dailySeries={[{ localDate: '2026-12-19', completionPercent: 100 }]} />);
    expect(screen.getByText(/At least 2 days/i)).toBeInTheDocument();

    render(
      <RefillStatusChart
        refillCounts={{
          totalTracked: 3,
          sufficient: 1,
          refillSoon: 1,
          refillRequired: 1,
          outOfStock: 0,
          estimateUnavailable: 0,
        }}
      />
    );
    expect(screen.getByText('Refill Required')).toBeInTheDocument();
  });
});
