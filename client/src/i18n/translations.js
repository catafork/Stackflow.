export const SUPPORTED_LANGUAGES = [
  { code: 'en', label: 'English', nativeLabel: 'English' },
  { code: 'ne', label: 'Nepali', nativeLabel: 'नेपाली' },
];

export const TRANSLATIONS = {
  en: {
    // Navigation
    'nav.home': 'Home',
    'nav.medicines': 'Medicines',
    'nav.family': 'Family',
    'nav.messages': 'Messages',
    'nav.profile': 'Profile',
    'nav.settings': 'Settings',
    'nav.emergency': 'Emergency',
    'nav.reports': 'Reports',
    'nav.refills': 'Refills',
    'nav.reminders': 'Reminders',
    'nav.notifications': 'Notifications',
    'nav.signOut': 'Sign Out',
    'nav.signIn': 'Sign In',
    'nav.createAccount': 'Create Account',

    // Home
    'home.hello': 'Hello',
    'home.viewingMySchedule': 'Viewing My Schedule',
    'home.viewingFamilySchedule': 'Viewing Family Schedule',
    'home.myself': 'Myself',
    'home.dailyProgress': 'Daily Progress',
    'home.quickActions': 'Quick Actions',
    'home.addMedicine': 'Add Medicine',
    'home.reminders': 'Reminders',
    'home.reports': 'Reports',
    'home.refills': 'Refills',
    'home.todaysMedicines': "Today's Medicines",
    'home.viewAll': 'View All',
    'home.taken': 'Taken',
    'home.upcoming': 'Upcoming',
    'home.unconfirmed': 'Unconfirmed',
    'home.missed': 'Missed',

    // Emergency & Contacts
    'emergency.title': 'Emergency & Contacts',
    'emergency.subtitle': 'Quick-call your trusted primary and secondary contacts.',
    'emergency.addContact': 'Add Contact',
    'emergency.primaryContact': 'Primary Emergency Contact',
    'emergency.secondaryContacts': 'Secondary Emergency Contacts',
    'emergency.call': 'Call',
    'emergency.sms': 'SMS',
    'emergency.messageInApp': 'In-App Chat',
    'emergency.copyPhone': 'Copy Phone',
    'emergency.copied': 'Copied',
    'emergency.setPrimary': 'Set Primary',
    'emergency.edit': 'Edit',
    'emergency.remove': 'Remove',
    'emergency.noContacts': 'No emergency contacts added yet',
    'emergency.emptyDesc':
      'Add a trusted family member, caregiver, neighbor, or doctor so their phone number is always one tap away. External contacts do not need a Medi Alarm account.',
    'emergency.addFromFamily': 'Add from Connected Family',
    'emergency.connectedFamilyDesc':
      'Being connected on Medi Alarm does not automatically make someone an emergency contact. Explicitly choose a connected person below to add them.',
    'emergency.disclaimerTitle': 'Contact Assistance Only',
    'emergency.disclaimerBody':
      'Medi Alarm does not automatically detect emergencies, dial numbers, or dispatch ambulances. You must manually place calls to your contacts or local emergency services.',

    // Settings Dashboard
    'settings.title': 'Settings & Accessibility',
    'settings.subtitle': 'Customize profile, security, notifications, sound, theme, accessibility, and language.',
    'settings.section.profile': 'Profile Settings',
    'settings.section.security': 'Account & Security',
    'settings.section.notifications': 'Notification Settings',
    'settings.section.sound': 'Sound & Alarm',
    'settings.section.appearance': 'Appearance',
    'settings.section.accessibility': 'Accessibility',
    'settings.section.language': 'Language',
    'settings.section.privacy': 'Privacy & Permissions',
    'settings.section.account': 'Account Management',
    'settings.exportData': 'Export Personal Data',
    'settings.deleteAccount': 'Delete Account Permanently',

    // Theme & Accessibility
    'theme.light': 'Light Mode',
    'theme.dark': 'Dark Mode',
    'theme.system': 'System Default',
    'font.small': 'Small',
    'font.default': 'Default',
    'font.large': 'Large',
    'font.xlarge': 'Extra Large',
    'a11y.highContrast': 'High Contrast Mode',
    'a11y.reducedMotion': 'Reduced Motion',

    // Common & Validation
    'common.save': 'Save Changes',
    'common.saving': 'Saving...',
    'common.cancel': 'Cancel',
    'common.delete': 'Delete',
    'common.confirm': 'Confirm',
    'common.saved': 'Settings saved and synchronized.',
    'validation.nameRequired': 'Please enter a name (at least 2 characters).',
    'validation.phoneRequired': 'Enter a valid phone number (7 to 15 digits).',
    'validation.emailInvalid': 'Please enter a valid email address.',
  },
  ne: {
    // Navigation
    'nav.home': 'गृहपृष्ठ',
    'nav.medicines': 'औषधिहरू',
    'nav.family': 'परिवार',
    'nav.messages': 'सन्देशहरू',
    'nav.profile': 'प्रोफाइल',
    'nav.settings': 'सेटिङहरू',
    'nav.emergency': 'आपतकालीन',
    'nav.reports': 'रिपोर्टहरू',
    'nav.refills': 'रिफिल',
    'nav.reminders': 'रिमाइन्डर',
    'nav.notifications': 'सूचनाहरू',
    'nav.signOut': 'साइन आउट',
    'nav.signIn': 'साइन इन',
    'nav.createAccount': 'खाता बनाउनुहोस्',

    // Home
    'home.hello': 'नमस्ते',
    'home.viewingMySchedule': 'मेरो तालिका हेर्दै',
    'home.viewingFamilySchedule': 'परिवारको तालिका हेर्दै',
    'home.myself': 'म आफैँ',
    'home.dailyProgress': 'दैनिक प्रगति',
    'home.quickActions': 'छिटो कार्यहरू',
    'home.addMedicine': 'औषधि थप्नुहोस्',
    'home.reminders': 'रिमाइन्डर',
    'home.reports': 'रिपोर्टहरू',
    'home.refills': 'रिफिल',
    'home.todaysMedicines': 'आजका औषधिहरू',
    'home.viewAll': 'सबै हेर्नुहोस्',
    'home.taken': 'खाएको',
    'home.upcoming': 'आगामी',
    'home.unconfirmed': 'बाँकी',
    'home.missed': 'छुटेको',

    // Emergency & Contacts
    'emergency.title': 'आपतकालीन र सम्पर्कहरू',
    'emergency.subtitle': 'आफ्ना प्रमुख र सहायक आपतकालीन सम्पर्कहरूलाई छिटो कल गर्नुहोस्।',
    'emergency.addContact': 'सम्पर्क थप्नुहोस्',
    'emergency.primaryContact': 'प्रमुख आपतकालीन सम्पर्क',
    'emergency.secondaryContacts': 'सहायक आपतकालीन सम्पर्कहरू',
    'emergency.call': 'कल गर्नुहोस्',
    'emergency.sms': 'एसएमएस',
    'emergency.messageInApp': 'एप सन्देश',
    'emergency.copyPhone': 'नम्बर कपी',
    'emergency.copied': 'कपी भयो',
    'emergency.setPrimary': 'प्रमुख बनाउनुहोस्',
    'emergency.edit': 'सम्पादन',
    'emergency.remove': 'हटाउनुहोस्',
    'emergency.noContacts': 'अहिलेसम्म कुनै आपतकालीन सम्पर्क थपिएको छैन',
    'emergency.emptyDesc':
      'विश्वसनीय परिवार, हेरचाहकर्ता, छिमेकी वा डाक्टरको फोन नम्बर थप्नुहोस्। बाहिरी सम्पर्कलाई Medi Alarm खाता आवश्यक पर्दैन।',
    'emergency.addFromFamily': 'जडित परिवारबाट थप्नुहोस्',
    'emergency.connectedFamilyDesc':
      'Medi Alarm मा जडान हुँदैमा कोही स्वचालित रूपमा आपतकालीन सम्पर्क बन्दैन। तलबाट आफैँ चयन गरी थप्नुहोस्।',
    'emergency.disclaimerTitle': 'सम्पर्क सहायता मात्र',
    'emergency.disclaimerBody':
      'Medi Alarm ले स्वचालित रूपमा आपतकाल पहिचान गर्दैन वा एम्बुलेन्स पठाउँदैन। कृपया आवश्यक पर्दा आफ्ना सम्पर्क वा स्थानीय आपतकालीन सेवामा आफैँ कल गर्नुहोस्।',

    // Settings Dashboard
    'settings.title': 'सेटिङ र पहुँचता',
    'settings.subtitle': 'प्रोफाइल, सुरक्षा, सूचना, ध्वनि, थिम, फन्ट आकार र भाषा व्यवस्थापन गर्नुहोस्।',
    'settings.section.profile': 'प्रोफाइल सेटिङ',
    'settings.section.security': 'खाता र सुरक्षा',
    'settings.section.notifications': 'सूचना सेटिङ',
    'settings.section.sound': 'ध्वनि र अलार्म',
    'settings.section.appearance': 'देखावट (थिम)',
    'settings.section.accessibility': 'पहुँचता (फन्ट र कन्ट्रास्ट)',
    'settings.section.language': 'भाषा',
    'settings.section.privacy': 'गोपनीयता र अनुमतिहरू',
    'settings.section.account': 'खाता व्यवस्थापन',
    'settings.exportData': 'व्यक्तिगत डाटा निर्यात गर्नुहोस्',
    'settings.deleteAccount': 'खाता स्थायी रूपमा मेटाउनुहोस्',

    // Theme & Accessibility
    'theme.light': 'लाइट मोड',
    'theme.dark': 'डार्क मोड',
    'theme.system': 'सिस्टम अनुसार',
    'font.small': 'सानो',
    'font.default': 'सामान्य',
    'font.large': 'ठूलो',
    'font.xlarge': 'धेरै ठूलो',
    'a11y.highContrast': 'उच्च कन्ट्रास्ट मोड',
    'a11y.reducedMotion': 'कम एनिमेसन',

    // Common & Validation
    'common.save': 'परिवर्तन सेभ गर्नुहोस्',
    'common.saving': 'सेभ हुँदैछ...',
    'common.cancel': 'रद्द गर्नुहोस्',
    'common.delete': 'मेटाउनुहोस्',
    'common.confirm': 'पुष्टि गर्नुहोस्',
    'common.saved': 'सेटिङहरू सेभ र सिङ्क गरियो।',
    'validation.nameRequired': 'कृपया कम्तीमा २ अक्षरको नाम लेख्नुहोस्।',
    'validation.phoneRequired': 'मान्य फोन नम्बर लेख्नुहोस् (७ देखि १५ अंक)।',
    'validation.emailInvalid': 'कृपया मान्य इमेल ठेगाना लेख्नुहोस्।',
  },
};

export function translate(language = 'en', key = '', fallback = '') {
  const dict = TRANSLATIONS[language] || TRANSLATIONS.en;
  if (dict[key] !== undefined) return dict[key];
  if (TRANSLATIONS.en[key] !== undefined) return TRANSLATIONS.en[key];
  return fallback || key;
}
