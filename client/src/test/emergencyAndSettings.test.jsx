import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { EmergencyContactForm } from '../components/emergency/EmergencyContactForm';
import { SUPPORTED_LANGUAGES, translate } from '../i18n/translations';
import {
  DEFAULT_PRIVACY_SETTINGS,
  DEFAULT_USER_SETTINGS,
  sanitizePrivacySettings,
  sanitizeUserSettings,
} from '../services/userSettingsService';
import { DEFAULT_ROUTINE_TIMES } from '../utils/routineTimes';
import {
  buildSmsHref,
  buildTelHref,
  formatPhoneDisplay,
  generateEmergencyContactId,
  sanitizeDialPhone,
  sortEmergencyContacts,
  validateEmergencyContact,
} from '../utils/emergencyValidation';
import { sanitizeReminderPreferences } from '../utils/reminderEngine';
import { DEFAULT_APPROVAL_PERMISSIONS, PROFILE_TAGS } from '../utils/validation';

describe('Emergency & Contact System + Settings & Accessibility', () => {
  it('validates emergency contact fields and builds safe tel:/sms: URIs', () => {
    const invalid = validateEmergencyContact({
      fullName: 'A',
      phoneNumber: '123',
      email: 'not-an-email',
      priority: 'urgent',
    });
    expect(invalid.fullName).toBeTruthy();
    expect(invalid.phoneNumber).toBeTruthy();
    expect(invalid.email).toBeTruthy();
    expect(invalid.priority).toBeTruthy();

    const valid = validateEmergencyContact({
      fullName: 'Sita Sharma',
      phoneNumber: '+977 980-123-4567',
      email: 'sita@example.com',
      priority: 'primary',
    });
    expect(Object.keys(valid)).toHaveLength(0);

    expect(sanitizeDialPhone('+977 (980) 123-4567')).toBe('+9779801234567');
    expect(buildTelHref('+977 980-123-4567')).toBe('tel:+9779801234567');
    expect(buildSmsHref('9801234567', 'Please call me')).toBe(
      'sms:9801234567?body=Please%20call%20me'
    );
    expect(formatPhoneDisplay('9801234567')).toBe('980-123-4567');
    expect(generateEmergencyContactId()).toMatch(/^EMG-/);
  });

  it('sorts primary emergency contact first and orders secondary contacts by priorityOrder', () => {
    const sorted = sortEmergencyContacts([
      { contactId: 'c3', fullName: 'Zara', priority: 'secondary', priorityOrder: 2 },
      { contactId: 'c2', fullName: 'Aarav', priority: 'secondary', priorityOrder: 1 },
      { contactId: 'c1', fullName: 'Mom', priority: 'primary', priorityOrder: 0 },
    ]);

    expect(sorted.map((c) => c.contactId)).toEqual(['c1', 'c2', 'c3']);
  });

  it('renders EmergencyContactForm, enforces validation, and submits valid contact details', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();

    render(
      <EmergencyContactForm
        open
        title="Add Emergency Contact"
        onSubmit={onSubmit}
        onClose={onClose}
      />
    );

    // Submit empty form -> shows validation errors and does not submit
    fireEvent.click(screen.getByRole('button', { name: /Save Contact/i }));
    expect(await screen.findByText(/Contact name must be between/i)).toBeInTheDocument();
    expect(screen.getByText(/Enter a valid phone number/i)).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();

    // Fill valid contact details -> submits cleanly
    fireEvent.change(screen.getByLabelText(/Full Name/i), {
      target: { value: 'Dr. Ramesh Karki' },
    });
    fireEvent.change(screen.getByLabelText(/Relationship/i), {
      target: { value: 'Family Doctor' },
    });
    fireEvent.change(screen.getByLabelText(/Phone Number/i), {
      target: { value: '+977 9841001122' },
    });
    fireEvent.change(screen.getByLabelText(/Email Address/i), {
      target: { value: 'dr.ramesh@clinic.org' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Save Contact/i }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        fullName: 'Dr. Ramesh Karki',
        relationship: 'Family Doctor',
        phoneNumber: '+977 9841001122',
        email: 'dr.ramesh@clinic.org',
        priority: 'primary',
      })
    );
  });

  it('sanitizes theme, 4-level font scaling, reduced motion, language, and least-privilege privacy defaults', () => {
    expect(sanitizeUserSettings({})).toEqual(DEFAULT_USER_SETTINGS);
    expect(
      sanitizeUserSettings({
        theme: 'dark',
        fontSize: 'xlarge',
        highContrast: true,
        reducedMotion: true,
        language: 'ne',
        routineTimes: {
          wakeUpTime: '06:30',
          lunchTime: '12:30',
          dinnerTime: '19:00',
          sleepTime: '22:30',
        },
      })
    ).toEqual({
      theme: 'dark',
      fontSize: 'xlarge',
      highContrast: true,
      reducedMotion: true,
      language: 'ne',
      routineTimes: {
        wakeUpTime: '06:30',
        lunchTime: '12:30',
        dinnerTime: '19:00',
        sleepTime: '22:30',
      },
    });

    // Rejects invalid enum values & invalid routine times safely back to defaults
    expect(
      sanitizeUserSettings({
        theme: 'neon',
        fontSize: 'giant',
        language: 'xx',
        routineTimes: { wakeUpTime: '99:99' },
      })
    ).toEqual({ ...DEFAULT_USER_SETTINGS, routineTimes: DEFAULT_ROUTINE_TIMES });

    // Privacy defaults stay least-privilege
    expect(sanitizePrivacySettings({})).toEqual(DEFAULT_PRIVACY_SETTINGS);
    expect(DEFAULT_PRIVACY_SETTINGS.defaultShareEmergencyContact).toBe(false);
    expect(DEFAULT_PRIVACY_SETTINGS.defaultShareMedicines).toBe(false);
    expect(DEFAULT_PRIVACY_SETTINGS.defaultShareHistory).toBe(false);
  });

  it('supports English and Nepali centralized translations with clean fallback', () => {
    expect(SUPPORTED_LANGUAGES.map((l) => l.code)).toEqual(['en', 'ne']);
    expect(translate('en', 'nav.home')).toBe('Home');
    expect(translate('ne', 'nav.home')).toBe('गृहपृष्ठ');
    expect(translate('ne', 'emergency.call')).toBe('कल गर्नुहोस्');
    expect(translate('en', 'settings.section.accessibility')).toBe('Accessibility');
    expect(translate('ne', 'settings.section.accessibility')).toBe('पहुँचता (फन्ट र कन्ट्रास्ट)');
    expect(translate('ne', 'nonexistent.key', 'Fallback')).toBe('Fallback');
  });

  it('sanitizes sound volume and vibration in reminder preferences without altering schedule fields', () => {
    const clean = sanitizeReminderPreferences({
      soundVolume: 65,
      vibrationEnabled: false,
      soundTone: 'clear_bell',
    });
    expect(clean.soundVolume).toBe(65);
    expect(clean.vibrationEnabled).toBe(false);
    expect(clean.soundTone).toBe('clear_bell');

    // Out-of-range volume falls back safely to 80
    const clamped = sanitizeReminderPreferences({ soundVolume: 250 });
    expect(clamped.soundVolume).toBe(80);
  });

  it('keeps profile tags strictly as editable labels that never alter least-privilege permissions', () => {
    expect(PROFILE_TAGS.map((t) => t.value)).toEqual(['patient', 'family_member', 'pharmacist']);
    expect(DEFAULT_APPROVAL_PERMISSIONS.viewEmergencyContact).toBe(false);
    expect(DEFAULT_APPROVAL_PERMISSIONS.editMedicines).toBe(false);
  });
});
