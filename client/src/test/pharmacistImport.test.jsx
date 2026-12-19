import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MedicineImportModal } from '../components/medicines/MedicineImportModal';
import { QrCodeScanner } from '../components/medicines/QrCodeScanner';
import { SixDigitCodeInput } from '../components/medicines/SixDigitCodeInput';
import { MedicineListEditor } from '../components/pharmacist/MedicineListEditor';
import { ShareCodeModal } from '../components/pharmacist/ShareCodeModal';
import { PharmacistWebRoute } from '../components/protected/ProtectedRoute';
import {
  buildExistingMedicinePayloadFromImport,
  findDuplicateActiveMedicine,
  getMedicineVerificationNotices,
  isValidSixDigitCode,
  parseScannedQrPayload,
  validateImportedMedicineBeforeSave,
} from '../utils/pharmacistListValidation';
import {
  canAccessPharmacistDashboard,
  isNativeMobileApp,
  isPharmacistProfileTag,
} from '../utils/platform';

const mockUseAuth = vi.fn();
vi.mock('../hooks/useAuth', () => ({
  useAuth: () => mockUseAuth(),
}));

const mockResolveSharedMedicineList = vi.fn();
const mockFetchShareCredentialsForList = vi.fn();
const mockGenerateShareCredentialsForList = vi.fn();
const mockRevokeShareCredentialsForList = vi.fn();
vi.mock('../services/pharmacistListService', () => ({
  resolveSharedMedicineList: (...args) => mockResolveSharedMedicineList(...args),
  fetchShareCredentialsForList: (...args) => mockFetchShareCredentialsForList(...args),
  generateShareCredentialsForList: (...args) => mockGenerateShareCredentialsForList(...args),
  revokeShareCredentialsForList: (...args) => mockRevokeShareCredentialsForList(...args),
}));

const mockFetchMedicinesForPatient = vi.fn();
const mockCreateMedicineRecord = vi.fn();
vi.mock('../services/medicineService', () => ({
  fetchMedicinesForPatient: (...args) => mockFetchMedicinesForPatient(...args),
  createMedicineRecord: (...args) => mockCreateMedicineRecord(...args),
}));

const mockCreateMedicineSchedule = vi.fn();
vi.mock('../services/medicineScheduleService', () => ({
  createMedicineSchedule: (...args) => mockCreateMedicineSchedule(...args),
}));

vi.mock('qrcode', () => ({
  default: {
    toDataURL: vi.fn().mockResolvedValue('data:image/png;base64,MOCK_QR_PNG'),
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  mockUseAuth.mockReturnValue({
    firebaseUser: { uid: 'patient_uid_1', emailVerified: true },
    userProfile: { userId: 'patient_uid_1', fullName: 'Sita Rai', profileTag: 'patient' },
    loading: false,
  });
  mockFetchMedicinesForPatient.mockResolvedValue([]);
  mockCreateMedicineRecord.mockImplementation(async ({ formValues }) => ({
    medicineId: `MED-2026-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
    ...formValues,
    status: 'active',
  }));
  mockCreateMedicineSchedule.mockResolvedValue({ scheduleId: 'SCH-1' });
});

describe('Platform Detection — Web-Only Pharmacist Dashboard vs APK', () => {
  it('blocks Pharmacist Dashboard in Android APK / Capacitor / WebView and allows only Pharmacist-tagged web users', () => {
    const pharmProfile = { profileTag: 'pharmacist' };
    const patientProfile = { profileTag: 'patient' };

    expect(isPharmacistProfileTag(pharmProfile)).toBe(true);
    expect(isPharmacistProfileTag(patientProfile)).toBe(false);

    // Web browser
    expect(isNativeMobileApp({ VITE_APP_PLATFORM: 'web' }, {}, { userAgent: 'Mozilla/5.0 Chrome/126' })).toBe(false);
    expect(canAccessPharmacistDashboard(pharmProfile, { VITE_APP_PLATFORM: 'web' }, {}, { userAgent: 'Mozilla/5.0' })).toBe(true);
    expect(canAccessPharmacistDashboard(patientProfile, { VITE_APP_PLATFORM: 'web' }, {}, { userAgent: 'Mozilla/5.0' })).toBe(false);

    // Android APK env flag
    expect(isNativeMobileApp({ VITE_APP_PLATFORM: 'apk' }, {}, {})).toBe(true);
    expect(canAccessPharmacistDashboard(pharmProfile, { VITE_APP_PLATFORM: 'apk' }, {}, {})).toBe(false);

    // Capacitor native runtime
    expect(isNativeMobileApp({}, { Capacitor: { isNativePlatform: () => true } }, {})).toBe(true);
    expect(
      canAccessPharmacistDashboard(pharmProfile, {}, { Capacitor: { isNativePlatform: () => true } }, {})
    ).toBe(false);

    // Android WebView user agent
    expect(
      isNativeMobileApp({}, {}, { userAgent: 'Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36' })
    ).toBe(true);
  });

  it('shows non-pharmacist notice on web when profile tag is not Pharmacist and redirects inside APK', () => {
    render(
      <MemoryRouter initialEntries={['/pharmacist']}>
        <Routes>
          <Route
            path="/pharmacist"
            element={
              <PharmacistWebRoute>
                <div>Secret Pharmacist Panel</div>
              </PharmacistWebRoute>
            }
          />
          <Route path="/dashboard" element={<div>Home Dashboard</div>} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.queryByText('Secret Pharmacist Panel')).not.toBeInTheDocument();
    expect(screen.getByText(/Pharmacist Dashboard \(Web Only\)/i)).toBeInTheDocument();

    // Simulate Capacitor APK runtime -> immediate redirect to /dashboard
    window.Capacitor = { isNativePlatform: () => true };
    mockUseAuth.mockReturnValue({
      firebaseUser: { uid: 'pharm_1', emailVerified: true },
      userProfile: { profileTag: 'pharmacist' },
      loading: false,
    });

    render(
      <MemoryRouter initialEntries={['/pharmacist']}>
        <Routes>
          <Route
            path="/pharmacist"
            element={
              <PharmacistWebRoute>
                <div>Secret Pharmacist Panel</div>
              </PharmacistWebRoute>
            }
          />
          <Route path="/dashboard" element={<div>Home Dashboard</div>} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByText('Home Dashboard')).toBeInTheDocument();
    expect(screen.queryByText('Secret Pharmacist Panel')).not.toBeInTheDocument();
    delete window.Capacitor;
  });
});

describe('Pharmacist List Validation, QR Parsing & Duplicate Detection', () => {
  it('flags missing clinical fields instead of inventing dosages/times and detects duplicate active medicines', () => {
    const incomplete = {
      medicineName: 'Metformin',
      strength: '',
      dosageInstructions: '',
      frequency: '',
      administrationTimes: [],
      startDate: '',
    };

    const notices = getMedicineVerificationNotices(incomplete);
    expect(notices.map((n) => n.field)).toEqual(
      expect.arrayContaining(['strength', 'dosageInstructions', 'frequency', 'administrationTimes', 'startDate'])
    );

    const saveErrors = validateImportedMedicineBeforeSave(incomplete);
    expect(saveErrors.strength).toBeTruthy();
    expect(saveErrors.dosageInstructions).toBeTruthy();
    expect(saveErrors.frequency).toBeTruthy();
    expect(saveErrors.startDate).toBeTruthy();

    const payload = buildExistingMedicinePayloadFromImport(
      {
        medicineName: 'Metformin',
        strength: '500 mg',
        dosageForm: 'Tablet',
        administrationRoute: 'Oral',
        dosageInstructions: '1 tablet',
        frequency: 'Twice daily',
        administrationTimes: ['08:00', '20:00'],
        duration: '30 days',
        startDate: '2026-12-20',
        foodInstruction: 'After food',
      },
      'patient_uid_1'
    );
    expect(payload.specialInstructions).toContain('After food');
    expect(payload.specialInstructions).toContain('Duration: 30 days');
    expect(payload.description).toContain('Tablet');

    const dup = findDuplicateActiveMedicine(payload, [
      { medicineName: 'Metformin', strength: '500 mg', dosageInstructions: '1 tablet', status: 'active' },
    ]);
    expect(dup).toBeTruthy();
    expect(
      findDuplicateActiveMedicine(payload, [
        { medicineName: 'Metformin', strength: '500 mg', status: 'discontinued' },
      ])
    ).toBeNull();
  });

  it('parses QR import URLs, opaque tokens, and 6-digit codes accurately', () => {
    expect(isValidSixDigitCode('482910')).toBe(true);
    expect(isValidSixDigitCode('12345')).toBe(false);
    expect(isValidSixDigitCode('48a910')).toBe(false);

    expect(
      parseScannedQrPayload('https://medireminder.app/medicines?importToken=AbCdEfGhIjKlMnOpQrStUvWx')
    ).toEqual({
      type: 'token',
      value: 'AbCdEfGhIjKlMnOpQrStUvWx',
    });

    expect(parseScannedQrPayload('482910')).toEqual({
      type: 'code',
      value: '482910',
    });

    expect(parseScannedQrPayload('https://evil.example.com/random')).toEqual({
      type: 'invalid',
      value: '',
    });
  });
});

describe('Pharmacist Multi-Medicine List Builder & Share Code Modal UI', () => {
  it('allows creating a list with multiple medicines, reviewing them, and submitting', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<MedicineListEditor defaultPharmacyName="City Care Pharmacy" onSubmit={onSubmit} />);

    fireEvent.change(screen.getByLabelText(/medicine list title/i), {
      target: { value: 'Post-Checkup Medicine List' },
    });

    // Medicine 1
    fireEvent.change(screen.getByLabelText(/medicine name/i), { target: { value: 'Amoxicillin' } });
    fireEvent.change(screen.getByLabelText(/^strength$/i), { target: { value: '500 mg' } });
    fireEvent.change(screen.getByLabelText(/dosage instructions/i), { target: { value: '1 capsule' } });
    fireEvent.click(screen.getByRole('button', { name: /add another medicine/i }));

    // Medicine 2
    fireEvent.change(screen.getByLabelText(/medicine name/i), { target: { value: 'Paracetamol' } });
    fireEvent.change(screen.getByLabelText(/^strength$/i), { target: { value: '650 mg' } });
    fireEvent.click(screen.getByRole('button', { name: /add another medicine/i }));

    expect(screen.getByText(/Medicines in This List \(2\)/i)).toBeInTheDocument();

    // Proceed to Final Review and submit
    fireEvent.click(screen.getByRole('button', { name: /review complete list/i }));
    expect(screen.getByText('Final Review')).toBeInTheDocument();
    expect(screen.getByText(/1\. Amoxicillin/)).toBeInTheDocument();
    expect(screen.getByText(/2\. Paracetamol/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /save & generate qr/i }));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Post-Checkup Medicine List',
          pharmacyName: 'City Care Pharmacy',
          medicines: expect.arrayContaining([
            expect.objectContaining({ medicineName: 'Amoxicillin', strength: '500 mg' }),
            expect.objectContaining({ medicineName: 'Paracetamol', strength: '650 mg' }),
          ]),
        })
      );
    });
  });

  it('displays QR code preview, 6-digit code, and supports revoking access', async () => {
    mockRevokeShareCredentialsForList.mockResolvedValue({ revoked: true });
    const onShareChanged = vi.fn();

    render(
      <ShareCodeModal
        open
        list={{ listId: 'PLST-1', title: 'Care List', shareStatus: 'active' }}
        initialShare={{
          code: '482910',
          qrToken: 'SecureTokenValue12345678901234',
          qrUrl: 'http://localhost:5174/medicines?importToken=SecureTokenValue12345678901234',
          status: 'active',
          expiresAt: new Date(Date.now() + 86400000).toISOString(),
        }}
        onClose={vi.fn()}
        onShareChanged={onShareChanged}
      />
    );

    expect(screen.getByTestId('generated-six-digit-code')).toHaveTextContent('482 910');
    expect(await screen.findByAltText(/QR code for Care List/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /revoke access/i }));

    await waitFor(() => {
      expect(mockRevokeShareCredentialsForList).toHaveBeenCalledWith('PLST-1');
      expect(
        screen.getByRole('heading', { name: /Sharing Access Revoked/i })
      ).toBeInTheDocument();
    });
  });
});

describe('Medicine Import Flow — 6-Digit Code, QR Token, Edit, Selective Add & Duplicate Protection', () => {
  it('supports pasting into SixDigitCodeInput and triggers onComplete', () => {
    const onChange = vi.fn();
    const onComplete = vi.fn();

    render(<SixDigitCodeInput value="" onChange={onChange} onComplete={onComplete} />);

    const box1 = screen.getByLabelText('Access code digit 1');
    fireEvent.paste(box1, {
      clipboardData: { getData: () => '482 910' },
    });

    expect(onChange).toHaveBeenCalledWith('482910');
    expect(onComplete).toHaveBeenCalledWith('482910');
  });

  it('resolves a 6-digit code, allows editing and deselecting medicines, requires explicit confirmation, and saves only selected non-duplicate medicines', async () => {
    mockFetchMedicinesForPatient.mockResolvedValue([
      {
        medicineId: 'MED-EXISTING',
        medicineName: 'Vitamin D3',
        strength: '1000 IU',
        dosageInstructions: '1 softgel',
        status: 'active',
      },
    ]);

    mockResolveSharedMedicineList.mockResolvedValue({
      importList: {
        title: 'Clinic Discharge List',
        pharmacyName: 'City Care Pharmacy',
        sharedByLabel: 'Pharmacist Maya',
        medicines: [
          {
            itemId: 'I1',
            medicineName: 'Amoxicillin',
            strength: '500 mg',
            dosageForm: 'Capsule',
            administrationRoute: 'Oral',
            dosageInstructions: '1 capsule',
            frequency: 'Twice daily',
            administrationTimes: ['08:00', '20:00'],
            startDate: '2026-12-20',
            foodInstruction: 'After food',
          },
          {
            itemId: 'I2',
            medicineName: 'Cetirizine',
            strength: '10 mg',
            dosageForm: 'Tablet',
            administrationRoute: 'Oral',
            dosageInstructions: '1 tablet',
            frequency: 'Once daily',
            administrationTimes: ['22:00'],
            startDate: '2026-12-20',
          },
          {
            itemId: 'I3',
            medicineName: 'Vitamin D3',
            strength: '1000 IU',
            dosageForm: 'Capsule',
            administrationRoute: 'Oral',
            dosageInstructions: '1 softgel',
            frequency: 'Once daily',
            administrationTimes: ['08:00'],
            startDate: '2026-12-20',
          },
        ],
      },
    });

    const onImported = vi.fn();
    render(<MedicineImportModal open onClose={vi.fn()} onImported={onImported} />);

    // Enter 6-Digit Code option
    fireEvent.click(screen.getByRole('button', { name: /enter 6-digit code/i }));
    const digit1 = screen.getByLabelText('Access code digit 1');
    fireEvent.paste(digit1, { clipboardData: { getData: () => '482910' } });

    await waitFor(() => {
      expect(mockResolveSharedMedicineList).toHaveBeenCalledWith({ code: '482910', token: '' });
    });

    // Review screen displays all 3 medicines; Vitamin D3 flagged as duplicate & unchecked
    expect(await screen.findByText('Clinic Discharge List')).toBeInTheDocument();
    expect(screen.getByText(/Already in your medicines/i)).toBeInTheDocument();

    // Edit Amoxicillin dosage before saving
    const editButtons = screen.getAllByRole('button', { name: /^edit$/i });
    fireEvent.click(editButtons[0]);
    const dosageInput = screen.getByDisplayValue('1 capsule');
    fireEvent.change(dosageInput, { target: { value: '1 capsule with water' } });
    fireEvent.click(screen.getByRole('button', { name: /^done$/i }));

    // Unselect Cetirizine so only Amoxicillin is imported
    fireEvent.click(screen.getByLabelText('Select Cetirizine'));

    // Add button stays disabled until explicit confirmation checkbox is checked
    const addBtn = screen.getByRole('button', { name: /add selected medicines \(1\)/i });
    expect(addBtn).toBeDisabled();

    fireEvent.click(screen.getByRole('checkbox', { name: /reviewed and confirmed/i }));
    expect(addBtn).not.toBeDisabled();

    fireEvent.click(addBtn);

    await waitFor(() => {
      expect(mockCreateMedicineRecord).toHaveBeenCalledTimes(1);
      expect(mockCreateMedicineRecord).toHaveBeenCalledWith(
        expect.objectContaining({
          createdBy: 'patient_uid_1',
          pharmacistId: 'patient_uid_1',
          formValues: expect.objectContaining({
            patientId: 'patient_uid_1',
            medicineName: 'Amoxicillin',
            dosageInstructions: '1 capsule with water',
          }),
        })
      );
      expect(mockCreateMedicineSchedule).toHaveBeenCalledTimes(1);
      expect(onImported).toHaveBeenCalledWith(expect.objectContaining({ addedCount: 1 }));
    });
  });

  it('auto-resolves QR importToken and displays clear error when code is revoked or expired', async () => {
    mockResolveSharedMedicineList.mockRejectedValueOnce(
      new Error('This sharing code has been revoked by the pharmacist.')
    );

    render(
      <MedicineImportModal
        open
        initialToken="RevokedQrToken1234567890123456"
        onClose={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(mockResolveSharedMedicineList).toHaveBeenCalledWith({
        code: '',
        token: 'RevokedQrToken1234567890123456',
      });
    });

    expect(
      await screen.findByText(/This sharing code has been revoked by the pharmacist\./i)
    ).toBeInTheDocument();
  });

  it('handles camera permission denial gracefully in QrCodeScanner with manual fallback', async () => {
    const origMedia = navigator.mediaDevices;
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockRejectedValue({ name: 'NotAllowedError' }),
      },
    });

    const onSwitchToManual = vi.fn();
    render(<QrCodeScanner onDetected={vi.fn()} onSwitchToManual={onSwitchToManual} />);

    expect(await screen.findByRole('alert')).toHaveTextContent(/Camera permission was denied/i);

    fireEvent.click(screen.getByRole('button', { name: /enter 6-digit code instead/i }));
    expect(onSwitchToManual).toHaveBeenCalledTimes(1);

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: origMedia,
    });
  });
});
