import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MedicalReportViewer } from '../components/medicalReports/MedicalReportViewer';
import { AiMedicineEntryPanel } from '../components/medicines/AiMedicineEntryPanel';
import { MedicineForm } from '../components/medicines/MedicineForm';
import {
  buildLocalReportKey,
  deleteLocalReportFile,
  formatBytes,
  getLocalReportFile,
  getLocalVaultStats,
  isLocalReportPath,
  saveLocalReportFile,
} from '../services/localReportStorage';
import {
  buildComparableLabHistory,
  mapExtractionToMedicineFormPrefill,
  MEDICAL_REPORT_CATEGORIES,
  validateMedicalReportFile,
  validateMedicineImageFile,
} from '../utils/aiMedicalValidation';

vi.mock('../hooks/useAuth', () => ({
  useAuth: () => ({
    firebaseUser: { uid: 'user-1', getIdToken: vi.fn().mockResolvedValue('mock-token') },
    userProfile: { fullName: 'Test User' },
  }),
}));

vi.mock('../services/aiMedicineService', () => ({
  extractMedicineUsingAi: vi.fn(),
  discardMedicineExtraction: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../services/medicalReportService', () => ({
  getAuthorizedReportUrl: vi.fn().mockResolvedValue('https://example.test/signed-report.pdf'),
  getAuthorizedReportPreview: vi.fn().mockResolvedValue({
    url: 'blob:http://localhost/local-report-preview',
    isObjectUrl: true,
    missingOnDevice: false,
  }),
  downloadMedicalReport: vi.fn().mockResolvedValue(true),
}));

describe('Category 15 — AI Medical Report OCR & Automatic Medicine Entry (Client)', () => {
  it('validates medical report and medicine image files accurately and exposes all 12 report categories', () => {
    expect(MEDICAL_REPORT_CATEGORIES).toHaveLength(12);
    expect(MEDICAL_REPORT_CATEGORIES).toContain('Blood Test');
    expect(MEDICAL_REPORT_CATEGORIES).toContain('CBC');
    expect(MEDICAL_REPORT_CATEGORIES).toContain('Diabetes Report');
    expect(MEDICAL_REPORT_CATEGORIES).toContain('MRI');
    expect(MEDICAL_REPORT_CATEGORIES).toContain('CT Scan');
    expect(MEDICAL_REPORT_CATEGORIES).toContain('Prescription');

    // Valid PDF report & JPG medicine image
    expect(validateMedicalReportFile({ type: 'application/pdf', size: 2 * 1024 * 1024 })).toBe('');
    expect(validateMedicalReportFile({ type: 'image/png', size: 1024 })).toBe('');
    expect(validateMedicalReportFile({ type: 'text/plain', size: 100 })).toMatch(/Unsupported file type/i);
    expect(validateMedicalReportFile({ type: 'application/pdf', size: 20 * 1024 * 1024 })).toMatch(/too large/i);

    expect(validateMedicineImageFile({ type: 'image/jpeg', size: 1024 * 500 })).toBe('');
    expect(validateMedicineImageFile({ type: 'application/pdf', size: 1024 })).toMatch(/Unsupported image type/i);
    expect(validateMedicineImageFile({ type: 'image/png', size: 12 * 1024 * 1024 })).toMatch(/too large/i);
  });

  it('compares repeated lab values only when units and reference ranges are compatible', () => {
    const reports = [
      {
        reportId: 'REP-1',
        title: 'Jan Lab',
        reportDate: '2026-01-10',
        aiSummary: {
          testResults: [
            { testName: 'HbA1c', result: '7.2', unit: '%', referenceRange: '4.0 - 5.6', status: 'high' },
            { testName: 'Glucose', result: '110', unit: 'mg/dL', referenceRange: '70 - 99', status: 'high' },
          ],
        },
      },
      {
        reportId: 'REP-2',
        title: 'Jun Lab',
        reportDate: '2026-06-15',
        aiSummary: {
          testResults: [
            { testName: 'HbA1c', result: '6.5', unit: '%', referenceRange: '4.0 - 5.6', status: 'high' },
            { testName: 'Glucose', result: '5.8', unit: 'mmol/L', referenceRange: '3.9 - 5.5', status: 'high' },
          ],
        },
      },
    ];

    const compared = buildComparableLabHistory(reports);
    const hba1c = compared.find((c) => c.testName === 'HbA1c');
    const glucose = compared.find((c) => c.testName === 'Glucose');

    expect(hba1c.comparable).toBe(true);
    expect(hba1c.delta).toBe(-0.7);
    expect(hba1c.unit).toBe('%');

    // Incompatible units (mg/dL vs mmol/L) must NOT imply a numeric trend
    expect(glucose.comparable).toBe(false);
    expect(glucose.delta).toBeNull();
    expect(glucose.incompatibilityReason).toMatch(/Units differ/i);
  });

  it('maps AI medicine extraction into MedicineForm without inventing missing schedule instructions', () => {
    const packageExtraction = {
      extractionId: 'AIX-1',
      sourceType: 'medicine_package',
      processingStatus: 'needs_verification',
      extractedFields: {
        medicineName: 'Metformin HCl',
        genericName: 'Metformin',
        strength: '500 mg',
        dosageForm: 'Tablet',
        administrationRoute: 'Oral',
        frequency: '',
        administrationTimes: [],
      },
      fieldVerificationStatus: {
        medicineName: 'extracted',
        genericName: 'extracted',
        strength: 'extracted',
        frequency: 'not_found',
      },
    };

    const prefill = mapExtractionToMedicineFormPrefill(packageExtraction);
    expect(prefill.values.medicineName).toBe('Metformin HCl');
    expect(prefill.values.strength).toBe('500 mg');
    expect(prefill.values.frequency).toBe('');
    expect(prefill.values.administrationTimes).toEqual([]);

    // Render MedicineForm with aiPrefill: must populate extracted fields, leave frequency unguessed, and never auto-save
    const onSubmit = vi.fn();
    render(<MedicineForm aiPrefill={prefill} onSubmit={onSubmit} />);

    expect(screen.getByLabelText(/Medicine Name/i)).toHaveValue('Metformin HCl');
    expect(screen.getByLabelText(/Medicine Strength/i)).toHaveValue('500 mg');
    expect(screen.getByText(/AI-Populated Draft/i)).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('shows Extracted / Needs Verification / Not Found badges in AiMedicineEntryPanel and requires explicit user confirmation', () => {
    const onUse = vi.fn();
    const onCancel = vi.fn();

    render(
      <AiMedicineEntryPanel
        ownerId="user-1"
        onUseExtracted={onUse}
        onCancelExtraction={onCancel}
        initialExtraction={{
          extractionId: 'AIX-2',
          sourceType: 'prescription',
          processingStatus: 'needs_verification',
          extractedFields: {
            medicineName: 'Amoxicillin',
            strength: '500 mg',
            dosageInstructions: '1 capsule',
            frequency: 'Three times daily',
            foodInstruction: 'After food',
          },
          fieldVerificationStatus: {
            medicineName: 'extracted',
            strength: 'extracted',
            dosageInstructions: 'needs_verification',
            frequency: 'extracted',
            durationText: 'not_found',
          },
          warnings: ['Handwriting on dosage was slightly faint.'],
        }}
      />
    );

    expect(screen.getByText('Amoxicillin')).toBeInTheDocument();
    expect(screen.getAllByText('Extracted').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Needs Verification').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Not Found').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: /Use Extracted Information/i }));
    expect(onUse).toHaveBeenCalledTimes(1);
    expect(onUse.mock.calls[0][0].values.medicineName).toBe('Amoxicillin');

    fireEvent.click(screen.getByRole('button', { name: /^Cancel$/i }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('renders MedicalReportViewer with AI Summary, Extracted Text, Original Report tabs, disclaimer, and owner-only Delete', () => {
    const sampleReport = {
      reportId: 'REP-100',
      ownerId: 'user-1',
      title: 'Annual Blood Panel',
      category: 'Blood Test',
      reportDate: '2026-12-18',
      fileType: 'application/pdf',
      storagePath: 'medicalReports/user-1/REP-100/blood.pdf',
      processingStatus: 'completed',
      extractedText: 'Hemoglobin 11.2 g/dL (Ref: 12.0 - 15.5) LOW',
      aiSummary: {
        reportInfo: {
          title: 'Annual Blood Panel',
          patientName: 'Test User',
          reportDate: '2026-12-18',
          facilityName: 'City Diagnostics Lab',
        },
        mainFindings: ['Hemoglobin slightly below stated reference range.'],
        testResults: [
          {
            testName: 'Hemoglobin',
            result: '11.2',
            unit: 'g/dL',
            referenceRange: '12.0 - 15.5',
            status: 'low',
            confidence: 'extracted',
          },
        ],
        importantObservations: ['Hemoglobin marked LOW (11.2 g/dL vs 12.0 - 15.5 g/dL).'],
        simpleExplanation: 'Hemoglobin carries oxygen in red blood cells.',
        doctorFollowUp: ['Ask your doctor whether follow-up iron studies are recommended.'],
        uncertainSections: [],
        disclaimer: 'Informational summary only. Not a medical diagnosis.',
      },
    };

    // Connected non-owner viewer: Delete button MUST NOT appear
    const { rerender } = render(
      <MedicalReportViewer report={sampleReport} isOwner={false} canEdit={false} onClose={() => {}} />
    );

    expect(screen.getByText('City Diagnostics Lab')).toBeInTheDocument();
    expect(screen.getByText('Hemoglobin')).toBeInTheDocument();
    expect(screen.getByText('11.2')).toBeInTheDocument();
    expect(screen.getByText(/Not Medical Advice/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Delete/i })).not.toBeInTheDocument();

    // Switch to Extracted Text tab
    fireEvent.click(screen.getByRole('tab', { name: /Extracted Text/i }));
    expect(screen.getByText(/Hemoglobin 11.2 g\/dL/i)).toBeInTheDocument();

    // Owner view: Delete button appears
    rerender(<MedicalReportViewer report={sampleReport} isOwner canEdit onClose={() => {}} />);
    expect(screen.getByRole('button', { name: /Delete/i })).toBeInTheDocument();
  });

  it('stores, organizes, reads, and deletes medical reports cleanly in on-device localReportStorage without cloud storage', async () => {
    const localKey = buildLocalReportKey('user-1', 'REP-LOCAL-1', 'cbc report.pdf');
    expect(isLocalReportPath(localKey)).toBe(true);
    expect(localKey).toBe('local://medicalReports/user-1/REP-LOCAL-1/cbc_report.pdf');

    const fakeFile = new File(['%PDF-1.4 fake content'], 'cbc report.pdf', {
      type: 'application/pdf',
    });

    await saveLocalReportFile({
      localKey,
      reportId: 'REP-LOCAL-1',
      ownerId: 'user-1',
      category: 'CBC',
      reportDate: '2026-12-20',
      file: fakeFile,
    });

    const loaded = await getLocalReportFile(localKey);
    expect(loaded).not.toBeNull();
    expect(loaded.category).toBe('CBC');
    expect(loaded.fileName).toBe('cbc report.pdf');

    const stats = await getLocalVaultStats('user-1');
    expect(stats.fileCount).toBeGreaterThanOrEqual(1);
    expect(stats.storedKeys.has(localKey)).toBe(true);
    expect(formatBytes(1536)).toBe('1.5 KB');

    await deleteLocalReportFile(localKey);
    expect(await getLocalReportFile(localKey)).toBeNull();
  });
});
