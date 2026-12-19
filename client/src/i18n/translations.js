export const SUPPORTED_LANGUAGES = [
  { code: 'en', label: 'English', nativeLabel: 'English' },
  { code: 'ne', label: 'Nepali', nativeLabel: 'नेपाली' },
];

export const TRANSLATIONS = {
  en: {
    // Brand & Meta
    'app.name': 'Medi Reminder',
    'app.pageTitle': 'Medi Reminder — Smart Medicine Reminder & Family Care',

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
    'nav.medicalReports': 'Medical Reports',
    'nav.notifications': 'Notifications',
    'nav.signOut': 'Sign Out',
    'nav.signIn': 'Sign In',
    'nav.createAccount': 'Create Account',
    'nav.language': 'Language',

    // Profile tags (editable display labels only)
    'tag.patient': 'Patient',
    'tag.family_member': 'Family Member',
    'tag.pharmacist': 'Pharmacist',
    'tag.admin': 'Administrator',

    // Auth
    'auth.welcomeBack': 'Welcome back to Medi Reminder',
    'auth.loginSubtitle': 'Sign in to manage your medicines, schedules, and family connections.',
    'auth.email': 'Email Address',
    'auth.password': 'Password',
    'auth.confirmPassword': 'Confirm Password',
    'auth.fullName': 'Full Name',
    'auth.phone': 'Phone Number',
    'auth.forgotPassword': 'Forgot Password?',
    'auth.signInBtn': 'Sign In',
    'auth.signingIn': 'Signing In...',
    'auth.continueGoogle': 'Continue with Google',
    'auth.newToApp': 'New to Medi Reminder?',
    'auth.createAnAccount': 'Create an account',
    'auth.createTitle': 'Create your Medi Reminder account',
    'auth.createSubtitle':
      'Every account has equal capabilities. Choose an editable profile tag and control your own connections and permissions.',
    'auth.createBtn': 'Create Account',
    'auth.creatingAccount': 'Creating Account...',
    'auth.alreadyHaveAccount': 'Already have an account?',
    'auth.orEmail': 'or continue with email',
    'auth.resetTitle': 'Reset your password',
    'auth.resetSubtitle': 'Enter your registered email address and we will send a password reset link.',
    'auth.sendResetEmail': 'Send Reset Email',
    'auth.sendingReset': 'Sending...',
    'auth.backToLogin': 'Back to Sign In',

    // Home Dashboard
    'home.hello': 'Hello',
    'home.viewingMySchedule': 'Viewing My Schedule',
    'home.viewingFamilySchedule': 'Viewing Family Schedule',
    'home.myself': 'Myself',
    'home.dashboard': 'Dashboard',
    'home.dailyProgress': 'Daily Progress',
    'home.dailyProgressTitle': "{name}'s Daily Progress",
    'home.remindersCompleted': '{taken} of {total} reminders completed',
    'home.quickActions': 'Quick Actions',
    'home.addMedicine': 'Add Medicine',
    'home.reminders': 'Reminders',
    'home.reports': 'Reports',
    'home.refills': 'Refills',
    'home.todaysMedicines': "Today's Medicines",
    'home.viewAll': 'View All',
    'home.searchToday': "Search today's medicines or timings...",
    'home.loadingSchedule': "Loading today's schedule...",
    'home.noScheduledToday': 'No medicines scheduled for today',
    'home.noScheduledDesc': 'Add a medicine with daily times to start receiving automatic reminders.',
    'home.noSearchMatch': 'No reminders match "{query}".',
    'home.clearSearch': 'Clear Search',
    'home.taken': 'Taken',
    'home.upcoming': 'Upcoming',
    'home.unconfirmed': 'Unconfirmed',
    'home.missed': 'Missed',
    'home.dueNow': 'Due Now',
    'home.skipped': 'Skipped',
    'home.synced': 'Synced',
    'home.pendingRequests': '{count} pending connection request(s) waiting for your approval.',
    'home.reviewRequests': 'Review Requests',

    // Medicines Hub
    'medicines.title': 'Medicines',
    'medicines.subtitle': 'Manage your medicines, schedules, and daily reminder times.',
    'medicines.viewing': 'Viewing:',
    'medicines.myMedicines': 'My Medicines',
    'medicines.canAddEdit': 'Can Add/Edit',
    'medicines.addMedicine': 'Add Medicine',
    'medicines.addFirst': 'Add First Medicine',
    'medicines.total': 'Total Medicines',
    'medicines.active': 'Active',
    'medicines.completed': 'Completed',
    'medicines.discontinued': 'Discontinued',
    'medicines.searchPlaceholder': 'Search by medicine name, generic name, ID, or Rx reference...',
    'medicines.allStatuses': 'All Statuses',
    'medicines.sortNewest': 'Recently Added',
    'medicines.sortOldest': 'Oldest First',
    'medicines.sortNameAsc': 'Name (A–Z)',
    'medicines.sortNameDesc': 'Name (Z–A)',
    'medicines.viewDetails': 'View Details',
    'medicines.edit': 'Edit',
    'medicines.schedule': '+ Schedule',
    'medicines.complete': 'Complete',
    'medicines.discontinue': 'Discontinue',
    'medicines.delete': 'Delete',
    'medicines.requestDelete': 'Request Delete',
    'medicines.cancelDeleteReq': 'Cancel Delete Request',
    'medicines.noMedicines': 'No medicines found',
    'medicines.noMedicinesDesc': 'No medicines have been recorded for {name} yet.',
    'medicines.noTimeSet': 'No reminder time set · Add Time',
    'medicines.loadMore': 'Load More Medicines',
    'medicines.loadingMore': 'Loading more medicines...',
    'medicines.period': 'Period',
    'medicines.ongoing': 'Ongoing',
    'routine.wakeup': 'Wake-up',
    'routine.lunch': 'Lunch',
    'routine.dinner': 'Dinner',
    'routine.sleep': 'Sleeping',

    // Family & Connections
    'family.title': 'Family',
    'family.addFamily': 'Add Family',
    'family.inviteTitle': 'Your Unique Invitation Code',
    'family.noActiveCode': 'No active code yet',
    'family.generate': 'Generate',
    'family.creating': 'Creating...',
    'family.enterCodeBtn': "Enter Relative's Invitation Code",
    'family.codeOptions': 'Code options & active codes',
    'family.hideCodeOptions': 'Hide code options',
    'family.newCode': 'New Code',
    'family.monitoringTitle': 'Family Monitoring Dashboard',
    'family.monitoringSub': 'Live monitoring {count} connected member(s)',
    'family.connectedHeading': 'Connected Family ({count})',
    'family.searchPlaceholder': 'Search family members...',
    'family.loading': 'Loading connected family...',
    'family.emptyTitle': 'No connected family yet',
    'family.emptyDesc':
      "Share your invitation code above or tap Enter Relative's Invitation Code to connect.",
    'family.noMatch': 'No family members match "{query}".',
    'family.connected': 'Connected',
    'family.message': 'Message',
    'family.disconnect': 'Disconnect',
    'family.permissionsGrantedTo': 'Permissions you grant to {name}',
    'family.allPermissions': 'All Permissions',
    'family.permShowMedicines': 'Show my Medicines',
    'family.permViewReports': 'Can view all my reports & adherence history',
    'family.permViewMedicalReports': 'Can view my uploaded medical reports & AI summaries',
    'family.permEditMedicines': 'Can create & edit my reminders & medicines',
    'family.permCareAlerts': 'Receive my care & missed-reminder alerts',
    'family.pendingRequests': 'Pending Connection Requests ({count})',
    'family.accept': 'Accept',
    'family.decline': 'Decline',
    'family.notSharedYet': "{name} hasn't shared their medicines or reports with you yet.",

    // Messages
    'messages.title': 'Messages',
    'messages.searchPlaceholder': 'Search family conversations...',
    'messages.loading': 'Loading conversations...',
    'messages.tapToChat': 'Tap to start chatting in real time',
    'messages.emptyTitle': 'No conversations yet',
    'messages.emptyMatch': 'No matching conversations',
    'messages.emptyDesc': 'Connect with a family member and turn on messaging to start chatting.',
    'messages.tryAnother': 'Try another search term.',
    'messages.goToFamily': 'Go to Family',
    'messages.privateTitle': 'Private Care Messaging',
    'messages.privateDesc':
      'Select a connected user from the list to send real-time messages, coordinate medicine reminders, or follow up on missed doses.',
    'messages.messagingOff': 'Messaging Off ({count})',
    'messages.enableInFamily': 'Enable messaging in Family settings',
    'messages.careWorkspace': 'Care Workspace',
    'messages.permissions': 'Permissions',
    'messages.loadEarlier': 'Load Earlier Messages',
    'messages.loadingEarlier': 'Loading earlier messages...',
    'messages.latestMessages': 'Latest messages',
    'messages.typePlaceholder': 'Type a message...',
    'messages.send': 'Send',
    'messages.you': 'You',

    // Reminders & Alarm
    'reminders.title': 'Medicine Reminders',
    'reminders.subtitle': 'Track and confirm today’s scheduled doses in real time.',
    'reminders.overdue': 'Overdue',
    'reminders.dueNow': 'Due Now',
    'reminders.upcoming': 'Upcoming',
    'reminders.completed': 'Completed',
    'reminders.snoozed': 'Snoozed',
    'reminders.taken': 'Taken',
    'reminders.skipped': 'Skipped',
    'reminders.missed': 'Missed',
    'reminders.snooze': 'Snooze',
    'reminders.remaining': 'Remaining',
    'reminders.todayTotal': "Today's Total",
    'reminders.preferences': 'Reminder Preferences',
    'reminders.syncSchedules': 'Sync Schedules',
    'reminders.alarmDueTitle': 'Medicine Reminder Due ({count})',
    'reminders.alarmDueSubtitle': 'Please confirm each scheduled medicine below.',
    'reminders.openDashboard': 'Open Reminders Dashboard',
    'reminders.closingDisclaimer': 'Closing this popup never marks a medicine as Taken.',
    'reminders.details': 'Medicine Details',

    // Voice Alarm
    'voice.title': 'Voice Alarm',
    'voice.subtitle': 'Plays your chosen voice automatically when a medicine reminder rings.',
    'voice.toggleLabel': 'Enable or disable Voice Alarm',
    'voice.chooseLabel': 'Choose medicine alarm voice',
    'voice.defaultBadge': 'Default',
    'voice.preview': 'Preview',
    'voice.stop': 'Stop',
    'voice.selected': 'Selected',
    'voice.tapToSelect': 'Tap to select',
    'voice.off': 'Off',
    'voice.playVoice': 'Play Voice',
    'voice.enabledMsg': 'Voice Alarm enabled.',
    'voice.disabledMsg': 'Voice Alarm turned off (chime tone will play instead).',
    'voice.selectedMsg': 'Voice Alarm set to {voice}.',
    'voice.saveError': 'Could not save voice preference. Please try again.',
    'voice.previewError': 'Unable to play voice preview in this browser.',

    // Reports, Refills, Medical Reports
    'reports.title': 'Reports & Analytics',
    'reports.subtitle': 'Track medicine adherence trends, daily statistics, and family progress.',
    'reports.overview': 'Overview',
    'reports.daily': 'Daily',
    'reports.weekly': 'Weekly',
    'reports.monthly': 'Monthly',
    'reports.connectedUsers': 'Connected Users',
    'reports.exportCsv': 'Export CSV',
    'reports.printPdf': 'Print / PDF',

    'refills.title': 'Medicine Refills & Inventory',
    'refills.subtitle': 'Track available quantities, estimated run-out dates, and refill history.',
    'refills.trackedTab': 'Tracked Inventory',
    'refills.historyTab': 'Refill History',
    'refills.adjustmentsTab': 'Adjustments',
    'refills.searchPlaceholder': 'Search tracked medicines...',

    'medicalReports.title': 'Medical Reports & AI OCR',
    'medicalReports.subtitle':
      'Store original reports privately on this device, extract text, and read plain-language AI summaries.',
    'medicalReports.uploadBtn': 'Upload Medical Report',
    'medicalReports.byCategory': 'By Category',
    'medicalReports.allReports': 'All Reports',
    'medicalReports.historyTab': 'History & Comparisons',
    'medicalReports.searchPlaceholder': 'Search title, lab, or OCR text...',
    'medicalReports.allCategories': 'All Categories',
    'medicalReports.aiSummary': 'AI Summary',
    'medicalReports.extractedText': 'Extracted Text',
    'medicalReports.originalReport': 'Original Report',
    'medicalReports.download': 'Download',
    'medicalReports.retryOcr': 'Retry AI OCR',
    'medicalReports.editDetails': 'Edit Details',
    'medicalReports.savedOnDevice': 'Saved on Device',

    // Notifications Popover
    'notifications.title': 'Notifications',
    'notifications.markAllRead': 'Mark all read',
    'notifications.settings': 'Notification Settings',
    'notifications.empty': 'No notifications yet',
    'notifications.viewAll': 'View all notifications',

    // Profile Page
    'profile.title': 'Profile',
    'profile.editProfile': 'Edit Profile',
    'profile.healthMenu': 'Health & Care Menu',
    'profile.remindersDesc': 'Live alarms, daily checklist & snooze',
    'profile.reportsDesc': 'Adherence graphs, history & CSV/PDF export',
    'profile.medicalReportsDesc': 'On-device lab report vault & AI summaries',
    'profile.refillsDesc': 'Stock levels, thresholds & refill logs',
    'profile.emergencyDesc': 'Primary/secondary quick-call contacts',
    'profile.settingsDesc': 'Theme, font size, sounds, Nepali/English & security',
    'profile.notificationsDesc': 'Alerts, family updates & preferences',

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
      'Add a trusted family member, caregiver, neighbor, or doctor so their phone number is always one tap away. External contacts do not need a Medi Reminder account.',
    'emergency.addFromFamily': 'Add from Connected Family',
    'emergency.connectedFamilyDesc':
      'Being connected on Medi Reminder does not automatically make someone an emergency contact. Explicitly choose a connected person below to add them.',
    'emergency.disclaimerTitle': 'Contact Assistance Only',
    'emergency.disclaimerBody':
      'Medi Reminder does not automatically detect emergencies, dial numbers, or dispatch ambulances. You must manually place calls to your contacts or local emergency services.',

    // Settings Dashboard
    'settings.title': 'Settings & Accessibility',
    'settings.subtitle':
      'Customize profile, security, notifications, sound, theme, accessibility, and language.',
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
    'settings.languageTitle': 'App Language (English / नेपाली)',
    'settings.languageDesc':
      'Switch between English and Nepali across navigation, dashboards, medicines, family, and settings.',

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
    'common.close': 'Close',
    'common.loading': 'Loading...',
    'common.saved': 'Settings saved and synchronized.',
    'validation.nameRequired': 'Please enter a name (at least 2 characters).',
    'validation.phoneRequired': 'Enter a valid phone number (7 to 15 digits).',
    'validation.emailInvalid': 'Please enter a valid email address.',
  },

  ne: {
    // Brand & Meta
    'app.name': 'Medi Reminder',
    'app.pageTitle': 'Medi Reminder — स्मार्ट औषधि रिमाइन्डर र परिवार हेरचाह',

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
    'nav.medicalReports': 'मेडिकल रिपोर्ट',
    'nav.notifications': 'सूचनाहरू',
    'nav.signOut': 'साइन आउट',
    'nav.signIn': 'साइन इन',
    'nav.createAccount': 'खाता बनाउनुहोस्',
    'nav.language': 'भाषा',

    // Profile tags (editable display labels only)
    'tag.patient': 'बिरामी',
    'tag.family_member': 'परिवार सदस्य',
    'tag.pharmacist': 'फार्मासिस्ट',
    'tag.admin': 'प्रशासक',

    // Auth
    'auth.welcomeBack': 'Medi Reminder मा पुनः स्वागत छ',
    'auth.loginSubtitle': 'आफ्ना औषधि, तालिका र परिवार जडान व्यवस्थापन गर्न साइन इन गर्नुहोस्।',
    'auth.email': 'इमेल ठेगाना',
    'auth.password': 'पासवर्ड',
    'auth.confirmPassword': 'पासवर्ड पुष्टि गर्नुहोस्',
    'auth.fullName': 'पूरा नाम',
    'auth.phone': 'फोन नम्बर',
    'auth.forgotPassword': 'पासवर्ड बिर्सनुभयो?',
    'auth.signInBtn': 'साइन इन गर्नुहोस्',
    'auth.signingIn': 'साइन इन हुँदैछ...',
    'auth.continueGoogle': 'Google बाट जारी राख्नुहोस्',
    'auth.newToApp': 'Medi Reminder मा नयाँ हुनुहुन्छ?',
    'auth.createAnAccount': 'खाता बनाउनुहोस्',
    'auth.createTitle': 'आफ्नो Medi Reminder खाता बनाउनुहोस्',
    'auth.createSubtitle':
      'सबै खातामा समान सुविधाहरू हुन्छन्। आफूले चाहेको प्रोफाइल ट्याग छान्नुहोस् र जडान तथा अनुमति आफैँ नियन्त्रण गर्नुहोस्।',
    'auth.createBtn': 'खाता बनाउनुहोस्',
    'auth.creatingAccount': 'खाता बन्दैछ...',
    'auth.alreadyHaveAccount': 'पहिले नै खाता छ?',
    'auth.orEmail': 'वा इमेलबाट जारी राख्नुहोस्',
    'auth.resetTitle': 'पासवर्ड रिसेट गर्नुहोस्',
    'auth.resetSubtitle': 'आफ्नो दर्ता इमेल ठेगाना लेख्नुहोस्, हामी पासवर्ड रिसेट लिङ्क पठाउनेछौँ।',
    'auth.sendResetEmail': 'रिसेट इमेल पठाउनुहोस्',
    'auth.sendingReset': 'पठाइँदैछ...',
    'auth.backToLogin': 'साइन इनमा फर्कनुहोस्',

    // Home Dashboard
    'home.hello': 'नमस्ते',
    'home.viewingMySchedule': 'मेरो तालिका हेर्दै',
    'home.viewingFamilySchedule': 'परिवारको तालिका हेर्दै',
    'home.myself': 'म आफैँ',
    'home.dashboard': 'ड्यासबोर्ड',
    'home.dailyProgress': 'दैनिक प्रगति',
    'home.dailyProgressTitle': '{name} को दैनिक प्रगति',
    'home.remindersCompleted': '{total} मध्ये {taken} रिमाइन्डर पूरा भयो',
    'home.quickActions': 'छिटो कार्यहरू',
    'home.addMedicine': 'औषधि थप्नुहोस्',
    'home.reminders': 'रिमाइन्डर',
    'home.reports': 'रिपोर्टहरू',
    'home.refills': 'रिफिल',
    'home.todaysMedicines': 'आजका औषधिहरू',
    'home.viewAll': 'सबै हेर्नुहोस्',
    'home.searchToday': 'आजका औषधि वा समय खोज्नुहोस्...',
    'home.loadingSchedule': 'आजको तालिका लोड हुँदैछ...',
    'home.noScheduledToday': 'आजका लागि कुनै औषधि तालिका छैन',
    'home.noScheduledDesc': 'स्वचालित रिमाइन्डर पाउन दैनिक समयसहित औषधि थप्नुहोस्।',
    'home.noSearchMatch': '"{query}" सँग मिल्ने रिमाइन्डर फेला परेन।',
    'home.clearSearch': 'खोजी हटाउनुहोस्',
    'home.taken': 'खाएको',
    'home.upcoming': 'आगामी',
    'home.unconfirmed': 'बाँकी',
    'home.missed': 'छुटेको',
    'home.dueNow': 'अहिले खाने समय',
    'home.skipped': 'छोडेको',
    'home.synced': 'सिङ्क भयो',
    'home.pendingRequests': '{count} वटा जडान अनुरोध तपाईँको स्वीकृतिको प्रतीक्षामा छ।',
    'home.reviewRequests': 'अनुरोध हेर्नुहोस्',

    // Medicines Hub
    'medicines.title': 'औषधिहरू',
    'medicines.subtitle': 'आफ्ना औषधि, तालिका र दैनिक रिमाइन्डर समय व्यवस्थापन गर्नुहोस्।',
    'medicines.viewing': 'हेर्दै:',
    'medicines.myMedicines': 'मेरा औषधिहरू',
    'medicines.canAddEdit': 'थप्न/सम्पादन मिल्ने',
    'medicines.addMedicine': 'औषधि थप्नुहोस्',
    'medicines.addFirst': 'पहिलो औषधि थप्नुहोस्',
    'medicines.total': 'जम्मा औषधिहरू',
    'medicines.active': 'सक्रिय',
    'medicines.completed': 'पूरा भएको',
    'medicines.discontinued': 'बन्द गरिएको',
    'medicines.searchPlaceholder': 'औषधिको नाम, जेनेरिक नाम वा ID द्वारा खोज्नुहोस्...',
    'medicines.allStatuses': 'सबै स्थिति',
    'medicines.sortNewest': 'भर्खरै थपिएको',
    'medicines.sortOldest': 'पुरानो पहिले',
    'medicines.sortNameAsc': 'नाम (A–Z)',
    'medicines.sortNameDesc': 'नाम (Z–A)',
    'medicines.viewDetails': 'विवरण हेर्नुहोस्',
    'medicines.edit': 'सम्पादन',
    'medicines.schedule': '+ तालिका',
    'medicines.complete': 'पूरा गर्नुहोस्',
    'medicines.discontinue': 'बन्द गर्नुहोस्',
    'medicines.delete': 'मेटाउनुहोस्',
    'medicines.requestDelete': 'मेटाउन अनुरोध',
    'medicines.cancelDeleteReq': 'मेटाउने अनुरोध रद्द',
    'medicines.noMedicines': 'कुनै औषधि फेला परेन',
    'medicines.noMedicinesDesc': '{name} का लागि अहिलेसम्म कुनै औषधि थपिएको छैन।',
    'medicines.noTimeSet': 'रिमाइन्डर समय सेट छैन · समय थप्नुहोस्',
    'medicines.loadMore': 'थप औषधिहरू लोड गर्नुहोस्',
    'medicines.loadingMore': 'थप औषधिहरू लोड हुँदैछ...',
    'medicines.period': 'अवधि',
    'medicines.ongoing': 'जारी छ',
    'routine.wakeup': 'बिहान उठ्दा',
    'routine.lunch': 'दिउँसो खाना',
    'routine.dinner': 'राति खाना',
    'routine.sleep': 'सुत्नुअघि',

    // Family & Connections
    'family.title': 'परिवार',
    'family.addFamily': 'परिवार थप्नुहोस्',
    'family.inviteTitle': 'तपाईँको विशेष निमन्त्रणा कोड',
    'family.noActiveCode': 'अहिलेसम्म कुनै सक्रिय कोड छैन',
    'family.generate': 'कोड बनाउनुहोस्',
    'family.creating': 'बन्दैछ...',
    'family.enterCodeBtn': 'आफन्तको निमन्त्रणा कोड हाल्नुहोस्',
    'family.codeOptions': 'कोड विकल्प र सक्रिय कोडहरू',
    'family.hideCodeOptions': 'कोड विकल्प लुकाउनुहोस्',
    'family.newCode': 'नयाँ कोड',
    'family.monitoringTitle': 'परिवार अनुगमन ड्यासबोर्ड',
    'family.monitoringSub': '{count} जना जडित सदस्यको प्रत्यक्ष अनुगमन',
    'family.connectedHeading': 'जडित परिवार ({count})',
    'family.searchPlaceholder': 'परिवारका सदस्य खोज्नुहोस्...',
    'family.loading': 'जडित परिवार लोड हुँदैछ...',
    'family.emptyTitle': 'अहिलेसम्म कोही परिवार जडित छैनन्',
    'family.emptyDesc':
      'माथिको निमन्त्रणा कोड सेयर गर्नुहोस् वा आफन्तको निमन्त्रणा कोड हाल्नुहोस् मा थिच्नुहोस्।',
    'family.noMatch': '"{query}" सँग मिल्ने परिवार सदस्य फेला परेनन्।',
    'family.connected': 'जडित',
    'family.message': 'सन्देश',
    'family.disconnect': 'जडान हटाउनुहोस्',
    'family.permissionsGrantedTo': '{name} लाई दिनुभएको अनुमतिहरू',
    'family.allPermissions': 'सबै अनुमतिहरू',
    'family.permShowMedicines': 'मेरा औषधिहरू देखाउनुहोस्',
    'family.permViewReports': 'मेरा सबै रिपोर्ट र इतिहास हेर्न पाउने',
    'family.permViewMedicalReports': 'मेरा मेडिकल रिपोर्ट र AI सारांश हेर्न पाउने',
    'family.permEditMedicines': 'मेरा रिमाइन्डर र औषधि थप्न/सम्पादन गर्न पाउने',
    'family.permCareAlerts': 'मेरा छुटेका औषधि सूचनाहरू पाउने',
    'family.pendingRequests': 'प्रतीक्षारत जडान अनुरोधहरू ({count})',
    'family.accept': 'स्वीकार गर्नुहोस्',
    'family.decline': 'अस्वीकार गर्नुहोस्',
    'family.notSharedYet': '{name} ले अहिलेसम्म आफ्ना औषधि वा रिपोर्ट सेयर गर्नुभएको छैन।',

    // Messages
    'messages.title': 'सन्देशहरू',
    'messages.searchPlaceholder': 'परिवारका कुराकानी खोज्नुहोस्...',
    'messages.loading': 'कुराकानीहरू लोड हुँदैछ...',
    'messages.tapToChat': 'प्रत्यक्ष कुराकानी सुरु गर्न ट्याप गर्नुहोस्',
    'messages.emptyTitle': 'अहिलेसम्म कुनै कुराकानी छैन',
    'messages.emptyMatch': 'मिल्दो कुराकानी फेला परेन',
    'messages.emptyDesc': 'कुराकानी सुरु गर्न परिवारको सदस्यसँग जोडिनुहोस् र सन्देश अनुमति खोल्नुहोस्।',
    'messages.tryAnother': 'अर्को शब्द खोज्नुहोस्।',
    'messages.goToFamily': 'परिवार पृष्ठमा जानुहोस्',
    'messages.privateTitle': 'निजी परिवार सन्देश',
    'messages.privateDesc':
      'प्रत्यक्ष सन्देश पठाउन, औषधि रिमाइन्डर समन्वय गर्न वा छुटेको डोजबारे सोध्न सूचीबाट जडित सदस्य छान्नुहोस्।',
    'messages.messagingOff': 'सन्देश बन्द ({count})',
    'messages.enableInFamily': 'परिवार सेटिङमा सन्देश अनुमति खोल्नुहोस्',
    'messages.careWorkspace': 'हेरचाह कार्यक्षेत्र',
    'messages.permissions': 'अनुमतिहरू',
    'messages.loadEarlier': 'पुराना सन्देशहरू लोड गर्नुहोस्',
    'messages.loadingEarlier': 'पुराना सन्देशहरू लोड हुँदैछ...',
    'messages.latestMessages': 'पछिल्ला सन्देशहरू',
    'messages.typePlaceholder': 'सन्देश लेख्नुहोस्...',
    'messages.send': 'पठाउनुहोस्',
    'messages.you': 'तपाईँ',

    // Reminders & Alarm
    'reminders.title': 'औषधि रिमाइन्डरहरू',
    'reminders.subtitle': 'आजका निर्धारित औषधि डोजहरू प्रत्यक्ष रूपमा ट्र्याक र पुष्टि गर्नुहोस्।',
    'reminders.overdue': 'समय नाघेको',
    'reminders.dueNow': 'अहिले खाने समय',
    'reminders.upcoming': 'आगामी',
    'reminders.completed': 'पूरा भएको',
    'reminders.snoozed': 'स्नुज गरिएको',
    'reminders.taken': 'खाएँ',
    'reminders.skipped': 'छोडेँ',
    'reminders.missed': 'छुटेको',
    'reminders.snooze': 'स्नुज गर्नुहोस्',
    'reminders.remaining': 'बाँकी',
    'reminders.todayTotal': 'आजको जम्मा',
    'reminders.preferences': 'रिमाइन्डर सेटिङहरू',
    'reminders.syncSchedules': 'तालिका सिङ्क गर्नुहोस्',
    'reminders.alarmDueTitle': 'औषधि खाने समय भयो ({count})',
    'reminders.alarmDueSubtitle': 'कृपया तलको प्रत्येक निर्धारित औषधिको स्थिति पुष्टि गर्नुहोस्।',
    'reminders.openDashboard': 'रिमाइन्डर ड्यासबोर्ड खोल्नुहोस्',
    'reminders.closingDisclaimer': 'यो पपअप बन्द गर्दा औषधि खाएको मानिँदैन।',
    'reminders.details': 'औषधि विवरण',

    // Voice Alarm
    'voice.title': 'आवाज अलार्म (Voice Alarm)',
    'voice.subtitle': 'औषधि खाने समय भएर अलार्म बज्दा तपाईँले रोजेको आवाज स्वचालित रूपमा बज्नेछ।',
    'voice.toggleLabel': 'आवाज अलार्म खोल्नुहोस् वा बन्द गर्नुहोस्',
    'voice.chooseLabel': 'औषधि अलार्मको आवाज छान्नुहोस्',
    'voice.defaultBadge': 'पूर्वनिर्धारित',
    'voice.preview': 'सुन्नुहोस्',
    'voice.stop': 'रोक्नुहोस्',
    'voice.selected': 'छनोट भयो',
    'voice.tapToSelect': 'छान्न थिच्नुहोस्',
    'voice.off': 'बन्द',
    'voice.playVoice': 'आवाज सुन्नुहोस्',
    'voice.enabledMsg': 'आवाज अलार्म खोलियो।',
    'voice.disabledMsg': 'आवाज अलार्म बन्द गरियो (सामान्य घण्टी बज्नेछ)।',
    'voice.selectedMsg': 'आवाज अलार्म {voice} मा सेट गरियो।',
    'voice.saveError': 'आवाज सेटिङ सेभ गर्न सकिएन। कृपया पुनः प्रयास गर्नुहोस्।',
    'voice.previewError': 'यस ब्राउजरमा आवाज प्रिभ्यू चलाउन सकिएन।',

    // Reports, Refills, Medical Reports
    'reports.title': 'रिपोर्ट र विश्लेषण',
    'reports.subtitle': 'औषधि सेवनको नियमितता, दैनिक तथ्याङ्क र परिवारको प्रगति हेर्नुहोस्।',
    'reports.overview': 'सारांश',
    'reports.daily': 'दैनिक',
    'reports.weekly': 'साप्ताहिक',
    'reports.monthly': 'मासिक',
    'reports.connectedUsers': 'जडित सदस्यहरू',
    'reports.exportCsv': 'CSV निर्यात',
    'reports.printPdf': 'प्रिन्ट / PDF',

    'refills.title': 'औषधि रिफिल र भण्डारण',
    'refills.subtitle': 'बाँकी औषधि परिमाण, अनुमानित सकिने मिति र रिफिल इतिहास हेर्नुहोस्।',
    'refills.trackedTab': 'ट्र्याक भण्डारण',
    'refills.historyTab': 'रिफिल इतिहास',
    'refills.adjustmentsTab': 'समायोजन इतिहास',
    'refills.searchPlaceholder': 'ट्र्याक गरिएका औषधि खोज्नुहोस्...',

    'medicalReports.title': 'मेडिकल रिपोर्ट र AI OCR',
    'medicalReports.subtitle':
      'मूल रिपोर्टहरू यही उपकरणमा निजी रूपमा सुरक्षित राख्नुहोस् र सरल भाषामा AI सारांश पढ्नुहोस्।',
    'medicalReports.uploadBtn': 'मेडिकल रिपोर्ट थप्नुहोस्',
    'medicalReports.byCategory': 'श्रेणी अनुसार',
    'medicalReports.allReports': 'सबै रिपोर्टहरू',
    'medicalReports.historyTab': 'इतिहास र तुलना',
    'medicalReports.searchPlaceholder': 'शीर्षक, ल्याब वा OCR पाठ खोज्नुहोस्...',
    'medicalReports.allCategories': 'सबै श्रेणीहरू',
    'medicalReports.aiSummary': 'AI सारांश',
    'medicalReports.extractedText': 'निकालिएको पाठ',
    'medicalReports.originalReport': 'मूल रिपोर्ट',
    'medicalReports.download': 'डाउनलोड',
    'medicalReports.retryOcr': 'AI OCR पुनः प्रयास',
    'medicalReports.editDetails': 'विवरण सम्पादन',
    'medicalReports.savedOnDevice': 'उपकरणमा सेभ गरिएको',

    // Notifications Popover
    'notifications.title': 'सूचनाहरू',
    'notifications.markAllRead': 'सबै पढिएको चिन्ह लगाउनुहोस्',
    'notifications.settings': 'सूचना सेटिङ',
    'notifications.empty': 'अहिलेसम्म कुनै सूचना छैन',
    'notifications.viewAll': 'सबै सूचनाहरू हेर्नुहोस्',

    // Profile Page
    'profile.title': 'प्रोफाइल',
    'profile.editProfile': 'प्रोफाइल सम्पादन',
    'profile.healthMenu': 'स्वास्थ्य र हेरचाह मेनु',
    'profile.remindersDesc': 'प्रत्यक्ष अलार्म, दैनिक सूची र स्नुज',
    'profile.reportsDesc': 'नियमितता ग्राफ, इतिहास र CSV/PDF निर्यात',
    'profile.medicalReportsDesc': 'उपकरणमै सुरक्षित ल्याब रिपोर्ट र AI सारांश',
    'profile.refillsDesc': 'बाँकी स्टक, रिफिल सीमा र इतिहास',
    'profile.emergencyDesc': 'प्रमुख र सहायक आपतकालीन सम्पर्कहरू',
    'profile.settingsDesc': 'थिम, फन्ट आकार, ध्वनि, नेपाली/अङ्ग्रेजी र सुरक्षा',
    'profile.notificationsDesc': 'सूचना, परिवार अपडेट र प्राथमिकताहरू',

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
      'विश्वसनीय परिवार, हेरचाहकर्ता, छिमेकी वा डाक्टरको फोन नम्बर थप्नुहोस्। बाहिरी सम्पर्कलाई Medi Reminder खाता आवश्यक पर्दैन।',
    'emergency.addFromFamily': 'जडित परिवारबाट थप्नुहोस्',
    'emergency.connectedFamilyDesc':
      'Medi Reminder मा जडान हुँदैमा कोही स्वचालित रूपमा आपतकालीन सम्पर्क बन्दैन। तलबाट आफैँ चयन गरी थप्नुहोस्।',
    'emergency.disclaimerTitle': 'सम्पर्क सहायता मात्र',
    'emergency.disclaimerBody':
      'Medi Reminder ले स्वचालित रूपमा आपतकाल पहिचान गर्दैन वा एम्बुलेन्स पठाउँदैन। कृपया आवश्यक पर्दा आफ्ना सम्पर्क वा स्थानीय आपतकालीन सेवामा आफैँ कल गर्नुहोस्।',

    // Settings Dashboard
    'settings.title': 'सेटिङ र पहुँचता',
    'settings.subtitle':
      'प्रोफाइल, सुरक्षा, सूचना, ध्वनि, थिम, फन्ट आकार र भाषा व्यवस्थापन गर्नुहोस्।',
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
    'settings.languageTitle': 'एप भाषा (English / नेपाली)',
    'settings.languageDesc':
      'नेभिगेसन, ड्यासबोर्ड, औषधि, परिवार, सन्देश र सेटिङहरूमा अङ्ग्रेजी र नेपाली भाषा परिवर्तन गर्नुहोस्।',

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
    'common.close': 'बन्द गर्नुहोस्',
    'common.loading': 'लोड हुँदैछ...',
    'common.saved': 'सेटिङहरू सेभ र सिङ्क गरियो।',
    'validation.nameRequired': 'कृपया कम्तीमा २ अक्षरको नाम लेख्नुहोस्।',
    'validation.phoneRequired': 'मान्य फोन नम्बर लेख्नुहोस् (७ देखि १५ अंक)।',
    'validation.emailInvalid': 'कृपया मान्य इमेल ठेगाना लेख्नुहोस्।',
  },
};

/**
 * Translates a key into the selected language ('en' or 'ne').
 * Supports:
 *   translate('ne', 'nav.home')
 *   translate('ne', 'missing.key', 'Fallback text')
 *   translate('ne', 'family.permissionsGrantedTo', { name: 'Ram' })
 *   translate('ne', 'family.permissionsGrantedTo', { name: 'Ram' }, 'Fallback')
 */
export function translate(language = 'en', key = '', varsOrFallback = '', maybeFallback = '') {
  const dict = TRANSLATIONS[language] || TRANSLATIONS.en;
  let template;

  if (dict[key] !== undefined) {
    template = dict[key];
  } else if (TRANSLATIONS.en[key] !== undefined) {
    template = TRANSLATIONS.en[key];
  } else if (typeof varsOrFallback === 'string' && varsOrFallback) {
    template = varsOrFallback;
  } else {
    template = maybeFallback || key;
  }

  if (varsOrFallback && typeof varsOrFallback === 'object') {
    return String(template).replace(/\{(\w+)\}/g, (_, token) =>
      varsOrFallback[token] !== undefined && varsOrFallback[token] !== null
        ? String(varsOrFallback[token])
        : `{${token}}`
    );
  }

  return template;
}

const NEPALI_WEEKDAYS = [
  'आइतबार',
  'सोमबार',
  'मङ्गलबार',
  'बुधबार',
  'बिहिबार',
  'शुक्रबार',
  'शनिबार',
];

const NEPALI_MONTHS = [
  'जनवरी',
  'फेब्रुअरी',
  'मार्च',
  'अप्रिल',
  'मे',
  'जुन',
  'जुलाई',
  'अगस्ट',
  'सेप्टेम्बर',
  'अक्टोबर',
  'नोभेम्बर',
  'डिसेम्बर',
];

/**
 * Formats a date nicely in English or clean Nepali Devanagari without relying
 * on inconsistent browser `ne-NP` ICU locale support.
 */
export function formatLocalizedDate(date = new Date(), language = 'en') {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  if (language === 'ne') {
    const weekday = NEPALI_WEEKDAYS[d.getDay()] || '';
    const month = NEPALI_MONTHS[d.getMonth()] || '';
    return `${weekday}, ${month} ${d.getDate()}`;
  }
  return d.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });
}

export function getLocalizedProfileTagLabel(tag, language = 'en') {
  const key = `tag.${tag || 'patient'}`;
  return translate(language, key, 'Patient');
}
