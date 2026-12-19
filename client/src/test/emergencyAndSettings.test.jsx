import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { EmergencyContactForm } from '../components/emergency/EmergencyContactForm';
import { VoiceAlarmSelector } from '../components/profile/VoiceAlarmSelector';
import {
  formatLocalizedDate,
  getLocalizedProfileTagLabel,
  SUPPORTED_LANGUAGES,
  translate,
  TRANSLATIONS,
} from '../i18n/translations';
import {
  DEFAULT_PRIVACY_SETTINGS,
  DEFAULT_USER_SETTINGS,
  sanitizePrivacySettings,
  sanitizeUserSettings,
} from '../services/userSettingsService';
import {
  ALARM_VOICE_OPTIONS,
  DEFAULT_ALARM_VOICE_ID,
  resolveAlarmVoice,
} from '../utils/alarmAudio';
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
      voiceAlarmEnabled: true,
      alarmVoice: 'nepali_female',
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

  it('supports English and Nepali centralized translations with 100% key/placeholder parity and Medi Reminder branding', () => {
    expect(SUPPORTED_LANGUAGES.map((l) => l.code)).toEqual(['en', 'ne']);
    expect(translate('en', 'app.name')).toBe('Medi Reminder');
    expect(translate('ne', 'app.name')).toBe('Medi Reminder');
    expect(translate('en', 'nav.home')).toBe('Home');
    expect(translate('ne', 'nav.home')).toBe('गृहपृष्ठ');
    expect(translate('ne', 'emergency.call')).toBe('कल गर्नुहोस्');
    expect(translate('en', 'settings.section.accessibility')).toBe('Accessibility');
    expect(translate('ne', 'settings.section.accessibility')).toBe('पहुँचता (फन्ट र कन्ट्रास्ट)');
    expect(translate('ne', 'nonexistent.key', 'Fallback')).toBe('Fallback');

    // Variable interpolation in both English and Nepali
    expect(translate('en', 'family.permissionsGrantedTo', { name: 'Ram' })).toBe(
      'Permissions you grant to Ram'
    );
    expect(translate('ne', 'family.permissionsGrantedTo', { name: 'राम' })).toBe(
      'राम लाई दिनुभएको अनुमतिहरू'
    );
    expect(translate('ne', 'home.remindersCompleted', { taken: 2, total: 4 })).toBe(
      '4 मध्ये 2 रिमाइन्डर पूरा भयो'
    );

    // Localized date & editable profile tag labels in Nepali
    expect(formatLocalizedDate(new Date(2026, 11, 20), 'ne')).toBe('आइतबार, डिसेम्बर 20');
    expect(getLocalizedProfileTagLabel('patient', 'ne')).toBe('बिरामी');
    expect(getLocalizedProfileTagLabel('family_member', 'ne')).toBe('परिवार सदस्य');
    expect(getLocalizedProfileTagLabel('pharmacist', 'ne')).toBe('फार्मासिस्ट');

    // Exact key & interpolation placeholder parity across every English and Nepali key
    const enKeys = Object.keys(TRANSLATIONS.en).sort();
    const neKeys = Object.keys(TRANSLATIONS.ne).sort();
    expect(neKeys).toEqual(enKeys);

    for (const key of enKeys) {
      const enVal = TRANSLATIONS.en[key];
      const neVal = TRANSLATIONS.ne[key];
      expect(typeof neVal).toBe('string');
      expect(neVal.trim().length).toBeGreaterThan(0);
      expect(enVal).not.toContain('Medi Alarm');
      expect(neVal).not.toContain('Medi Alarm');

      const enTokens = [...enVal.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
      const neTokens = [...neVal.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
      expect(neTokens).toEqual(enTokens);
    }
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

  it('defaults Voice Alarm to Nepali Female, exposes all 4 DefaultVoices files, and previews/selects voices cleanly', async () => {
    expect(DEFAULT_ALARM_VOICE_ID).toBe('nepali_female');
    expect(DEFAULT_USER_SETTINGS.alarmVoice).toBe('nepali_female');
    expect(DEFAULT_USER_SETTINGS.voiceAlarmEnabled).toBe(true);
    expect(ALARM_VOICE_OPTIONS.map((v) => v.fileName)).toEqual([
      'Nepali-Female.wav',
      'Nepali-Male.wav',
      'English-Female.wav',
      'English-Male.wav',
    ]);
    expect(resolveAlarmVoice('unknown_voice').url).toBe('/voices/Nepali-Female.wav');

    const playMock = vi.fn().mockResolvedValue(undefined);
    const pauseMock = vi.fn();
    const audioInstances = [];
    const OriginalAudio = window.Audio;
    window.Audio = vi.fn(function MockAudio(src) {
      const inst = { src, volume: 1, preload: '', currentTime: 0, play: playMock, pause: pauseMock };
      audioInstances.push(inst);
      return inst;
    });

    try {
      render(<VoiceAlarmSelector />);

      // Default Nepali Female is checked by default and all 4 voices are shown
      const nepaliFemaleRadio = screen.getByRole('radio', { name: /Nepali Female/i });
      expect(nepaliFemaleRadio).toHaveAttribute('aria-checked', 'true');
      expect(screen.getByRole('radio', { name: /Nepali Male/i })).toBeInTheDocument();
      expect(screen.getByRole('radio', { name: /English Female/i })).toBeInTheDocument();
      expect(screen.getByRole('radio', { name: /English Male/i })).toBeInTheDocument();

      // Previewing English Male plays `/voices/English-Male.wav`
      fireEvent.click(screen.getByRole('button', { name: /Preview English Male/i }));
      await waitFor(() => {
        expect(playMock).toHaveBeenCalledTimes(1);
      });
      expect(audioInstances[0].src).toBe('/voices/English-Male.wav');

      // Clicking Stop halts playback cleanly
      fireEvent.click(screen.getByRole('button', { name: /Stop English Male/i }));
      expect(pauseMock).toHaveBeenCalled();
    } finally {
      window.Audio = OriginalAudio;
    }
  });
});
