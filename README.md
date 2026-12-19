# Medi Alarm — Smart Medicine Reminder & Family Care App

A full-stack healthcare reminder and care-coordination platform built with **React (Vite)**, **Express**, and **Firebase (Authentication, Cloud Firestore, Storage, Cloud Messaging, Cloud Functions & Cloud Scheduler)** using **User-Controlled Access Permissions**.

## Permission Architecture: User-Controlled Access

- **Patient**, **Family Member**, and **Pharmacist** are **editable profile tags only** — never permission roles.
- Every registered verified user has the same core capabilities and can switch their profile tag anytime on the Dashboard or Profile page.
- All cross-user access requires an **accepted connection** (`patientAccess/{ownerId}_{granteeId}`) and **explicitly granted permission scopes** (15 granular scopes with least-privilege defaults — only `viewBasicInfo` pre-checked when approving; all sensitive medical, history, notification, and write scopes start denied):
  - **Profile:** `viewBasicInfo`, `viewEmergencyContact`
  - **Medicines:** `viewMedicines`, `viewMedicineSchedules`, `viewReminderStatuses`
  - **History & Reports:** `viewReminderHistory`, `viewAdherenceStats`, `exportReports`
  - **Prescriptions:** `viewPrescriptions`, `viewRefillInfo`
  - **Communication:** `receiveCareUpdates`, `sendMessages`
  - **Manage (Explicit Write):** `editMedicines`, `managePrescriptions`, `editProfile`, `recordReminders`, `manageRefills`

---

## Integrated Modules

1. **Authentication, Profiles & Account Settings (`/login`, `/register`, `/forgot-password`, `/auth/action`, `/profile`, `/settings`)**
2. **Medicine & Schedule Management (`/medicines`, `/medicines/new`, `/medicines/:medicineId`)**
3. **Medicine Reminder & Alarm System (`/reminders` + global `MedicineAlarmOverlay`)**
4. **Module 1 – Family Connection System (`/connections`, `/connected/:ownerId`):**
   - Cryptographically random 10-character invitation codes with configurable expiration (`1h`–`30d`) and usage limits (`1`, `3`, `5`, `10`, or unlimited) + share/copy/disable controls.
   - Full connection lifecycle (**Pending**, **Accepted**, **Rejected**, **Cancelled**, **Expired**, **Revoked**), duplicate prevention, cancel pending sent requests, remove/revoke immediately, immutable `connectionEvents`, and **Connected Users Dashboard** with avatars, tags, granted permissions, and latest authorized activity.
5. **Module 2 – Medicine Tracking, History & Adherence (`/history`):**
   - Built directly on `medicineReminders`, `medicines`, `reminderEvents`, and `medicineAuditLogs` (zero duplication).
   - **Daily History** (date picker, scheduled vs actual confirmation times, status, notes), **Weekly History** (7-day trend bar chart + breakdown), **Monthly History** (interactive calendar grid with completion indicators), **Adherence Reports** (`Completion % = Taken / Eligible Scheduled × 100`, excluding cancelled/unelapsed doses, clearly separating Skipped vs Missed, preserving completed & discontinued medicines), and **Audit Log**.
   - Authorized connected users can switch workspaces on `/history` to monitor permitted history & adherence in real time; revoking access blocks access immediately.
6. **Module 3 – Centralized Real-Time Notification System (`/notifications` + Navbar unread badge):**
   - Unified notification center covering all 5 categories (**Medicine Reminders**, **Family Updates**, **Medicine & Prescription Updates**, **Connections & Permissions**, and **Messages** for Category 9).
   - Date-grouped feed, category & unread filters, Mark Read / Mark All Read / Dismiss, and deep-link click navigation.
   - Strictly owner-private `notificationPreferences/{userId}` with all 8 category toggles, **privacy-safe lock-screen push previews enabled by default**, and real FCM Web Push device management.
   - Permission-aware server & Cloud Functions triggers (`onPatientAccessWritten`, `onMedicineReminderWritten`, `onConversationMessageCreated`, `processDueReminders`) verify accepted connection, `receiveCareUpdates`, required view scope, and recipient preferences before dispatching with retry backoff and invalid token cleanup.
7. **Category 9 – Family Messaging System (`/messages` + Navbar unread messages badge):**
   - Private 1-to-1 real-time messaging (`conversations/{conversationId}` + `conversations/{conversationId}/messages/{messageId}`) strictly gated by accepted connection (`accessStatus == 'active'`) AND explicit `sendMessages` permission — never by profile tags.
   - Real-time Firestore sync, cursor-based lazy-loading pagination (**Load Earlier Messages**), latest message previews, unread counts, delivery/read status (`Sending`, `Sent`, `Read`, `Failed — Retry`), deterministic duplicate prevention, and honest online / last-seen presence (`userPresence/{userId}`).
   - Explicit **Medicine Update** quick composer (Upcoming Reminder, Schedule Update, Missed Dose Follow-up, Care Note) that never automatically attaches prescriptions or private clinical records.
   - Revoking `sendMessages` or removing a connection immediately blocks further reading & sending in Firestore Rules and backend APIs while preserving historical messages securely (never silently deleted).
   - Fully integrated with Category 8 notifications (`category: 'message'`, `eventType: 'new_message'`, privacy-safe push previews, deduplicated via `msg_<messageId>`).
8. **Medicine Refill Reminder System (`/refills`):**
   - Tracks available quantities, units, quantity per dose, refill thresholds (remaining days, remaining quantity, or both), optional configurable `autoDeductOnTaken` (strictly on confirmed Taken doses), and estimated remaining supply (`Available Quantity / Estimated Daily Consumption`) & run-out dates computed directly from existing schedules.
   - Supports all 5 refill statuses (**Sufficient Supply**, **Refill Soon**, **Refill Required**, **Out of Stock**, **Estimate Unavailable** — never inventing estimates for PRN/irregular schedules), transactional **Mark as Refilled** (`medicineRefillHistory`), manual **Inventory Adjustments** (`inventoryAdjustments`), deduplicated refill alerts (`category: 'refill'`), and permission-gated family monitoring (`viewRefillInfo` / `manageRefills`).
9. **Reports & Analytics System (`/reports`):**
   - Centralized analytics dashboard with reusable date presets (**Today**, **Yesterday**, **This Week**, **Last Week**, **This Month**, **Last Month**, **Custom Range**), SVG visualizations (Taken/Skipped/Missed Doughnut, Daily Stacked Activity Bar Chart, Weekly/Monthly Adherence Trend Line Chart, Medicine Comparison Bars, Refill Status Overview), Daily/Weekly/Monthly reports, Authorized Connected Users Overview (Family Monitoring & Pharmacist-tagged care monitoring strictly by granted permissions), and permission-gated CSV & printable PDF export (`exportReports`).
10. **Emergency & Contact System (`/emergency`):**
   - Manage multiple external or explicitly selected connected-family emergency contacts (`emergencyContacts/{contactId}`) with Primary/Secondary priority ordering, phone validation/formatting, and user-initiated **Call (`tel:`)**, **SMS (`sms:`)**, **Copy Number**, and in-app **Chat** quick-contact cards.
   - Being connected never automatically adds someone as an emergency contact; visibility to connected users requires explicit `viewEmergencyContact` permission enforced in Firestore Rules and backend APIs.
   - Strictly a manual contact & assistance interface — does **not** automatically detect emergencies, place automatic calls, dispatch ambulances, or replace professional emergency services.
11. **Centralized Settings & Accessibility (`/settings`):**
   - 9-section responsive dashboard: **Profile Settings** (photo, full name, optional username, editable Patient/Family Member/Pharmacist tag), **Account & Security** (re-authenticated password change, password reset, email verification, linked providers, revoke other sessions), **Notification Settings** (all 9 toggles, lock-screen preview privacy, FCM devices), **Sound & Alarm Settings** (tone picker, preview, volume slider, vibration toggle where supported, snooze/timezone, plus configurable **Default Daily Routine Times** for Wake-up / Lunch / Dinner / Sleeping auto-selected by Prescribed Frequency), **Appearance** (**Light / Dark / System Default** synced across devices), **Accessibility** (**Small / Default / Large / Extra Large** font scale, High Contrast, Reduced Motion), **Language** (**English** & **नेपाली / Nepali** centralized i18n), **Privacy & Permissions** (live `PermissionMatrix` + `privacySettings` defaults), and **Account Management** (Personal Data JSON export, documented deletion/retention policy, logout, re-authenticated permanent account deletion).
12. **Category 15 – AI Medical Report OCR, Summarization & Automatic Medicine Entry (`/medical-reports`, `/medicines/new`, `/medicines`):**
   - **AI Medical Report OCR (`/medical-reports`):** Upload private PDF/JPG/JPEG/PNG medical reports (12 clinical categories) to Firebase Storage, extract readable text & structured non-diagnostic summaries via server-side **Google Gemini** (`GEMINI_API_KEY` never exposed to frontend), view **AI Summary**, **Extracted Text**, and **Original Report** (authorized Storage download URL), compare repeated lab values chronologically only when units & reference ranges are compatible, and share reports selectively using separate `viewMedicalReports` and `uploadMedicalReports` permissions.
   - **AI Automatic Medicine Entry (`Add Medicine Using AI`):** Integrated directly into the existing `AddMedicine` page and `MedicinesHubPage` modal. Supports camera capture & image upload (JPG/JPEG/PNG) for medicine packages/labels or prescriptions, enforces Smart Extraction Rules (never guesses frequency/duration from a package label; flags uncertain fields as `Needs Verification` and missing fields as `Not Found`), displays a side-by-side review screen (**Use Extracted Information** / **Cancel**), and populates the existing `MedicineForm` so users always verify before saving into `medicines` and generating reminders.

---

## Firestore Collections

- `users/{userId}` · `patients/{ownerId}` · `careInvites/{inviteCode}` · `patientAccess/{ownerId}_{granteeId}` · `connectionEvents/{eventId}`
- `medicines/{medicineId}` · `medicineSchedules/{scheduleId}` · `medicineAuditLogs/{logId}`
- `medicineReminders/{reminderId}` · `reminderPreferences/{userId}` · `reminderEvents/{eventId}`
- `notifications/{notificationId}` · `notificationPreferences/{userId}` · `notificationTokens/{tokenId}`
- `conversations/{conversationId}` · `conversations/{conversationId}/messages/{messageId}` · `userPresence/{userId}`
- `medicineInventory/{medicineId}` · `medicineRefillHistory/{refillId}` · `inventoryAdjustments/{adjustmentId}` · `adherenceSummaries/{summaryId}` · `analyticsSummaries/{summaryId}`
- `emergencyContacts/{contactId}` · `userSettings/{userId}` · `privacySettings/{userId}`
- `medicalReports/{reportId}` · `medicalReportProcessing/{processingId}` · `medicineAiExtractions/{extractionId}`

---

## Setup, Firebase Configuration & Deployment

### Quick start for teammates

Use **Node.js 20** (the Firebase Cloud Functions runtime version) and npm. Clone the team branch, install the root, client, server, and Cloud Functions dependencies, then configure the Firebase environment files:

```bash
git clone --branch arsalsanaansari1121-a11y https://github.com/catafork/Stackflow.git
cd Stackflow
npm install
npm run install:all
cp client/.env.example client/.env
cp server/.env.example server/.env
```

In PowerShell, use these environment-file copy commands instead:

```powershell
Copy-Item client/.env.example client/.env
Copy-Item server/.env.example server/.env
```

Before starting the app:

1. Create or select a Firebase project. In **Project settings → General**, copy the Firebase Web App configuration into `client/.env` (`VITE_FIREBASE_*` values).
2. In Firebase Console, enable the Authentication providers you intend to use, and set up **Firestore Database** and **Storage**. Add your local development host to Authentication's authorized domains if needed.
3. Configure `server/.env` with the same Firebase project ID and storage bucket. For server features that read/write Firestore or Storage, create a Firebase Admin service account and set `FIREBASE_SERVICE_ACCOUNT_PATH` to its local file path (or use `FIREBASE_SERVICE_ACCOUNT_JSON`). **Never commit or share service-account credentials or `.env` files.**
4. Optional services need their own credentials: add a server-side Gemini API key for AI features, a Web Push VAPID public key to `client/.env` for push notifications, and TURN credentials to `server/.env` for reliable calling across restrictive networks. See the example env files for the exact variable names.

Start the client and API together:

```bash
npm run dev
```

The client is at `http://localhost:5173` and the API is at `http://localhost:5000`. Firebase credentials and optional service keys are not included in the repository; each teammate must configure their own authorized Firebase project.

Run the automated checks:

```bash
npm test
npm run build
```

The setup above installs Cloud Functions dependencies too. Deploying Firebase resources is optional and requires the Firebase CLI, access to the selected Firebase project, and (for Cloud Scheduler) the Blaze plan. Select the intended project before deploying:

```bash
npx firebase-tools login
```

Only deploy rules and functions to a Firebase project you are authorized to manage; deployment changes that project's resources.

### Firebase setup and deployment

**Publish Firestore Rules, Indexes & Storage Rules:**
   ```bash
   npx firebase-tools deploy --project <your-firebase-project-id> --only firestore:rules,firestore:indexes,storage
   ```
   *(Or copy-paste `firestore.rules` into **Firebase Console → Firestore Database → Rules → Publish**.)*

**Server-Side Google Gemini AI Setup (Required for Medical Report OCR & AI Medicine Entry):**
   - Copy `server/.env.example` to `server/.env` and configure:
     ```env
     GEMINI_API_KEY=your_google_ai_studio_api_key
     GEMINI_MODEL=gemini-3.5-flash-lite
     ```
   - **Security:** Keep `GEMINI_API_KEY` strictly in `server/.env` (never in `client/.env` or frontend source).

**Optional Web Push (FCM):** Generate a Web Push VAPID key in **Firebase Console → Project Settings → Cloud Messaging → Web Push certificates** and add `VITE_FIREBASE_VAPID_KEY=<public_key>` to `client/.env`.

**Deploy Cloud Functions & Cloud Scheduler (Firebase Blaze plan):**
   ```bash
   npx firebase-tools deploy --project <your-firebase-project-id> --only functions
   ```

---

## Known Web Platform & Emergency Limitations

- **Emergency Contacts are Manual Only:** The Emergency & Contact interface only helps users quickly call or message their chosen emergency contacts (`tel:` / `sms:`). It never performs automatic emergency detection, automatic calling, ambulance dispatch, or medical diagnosis, and is not a replacement for local emergency services.
- **Browser Sound, Volume & Vibration:** Web browsers cannot override hardware device mute switches, guarantee vibration on unsupported desktop/iOS devices, or guarantee audio alarms when the browser is fully closed.
- Web browsers and mobile OS power management (especially when the browser process is completely closed or Do Not Disturb is active) may delay or suppress background web push notifications and audio chimes; guaranteed wake-from-sleep alarms require a native mobile app.
- Cloud Scheduler functions (`generateDailyReminders`, `processDueReminders`) require the Firebase Blaze plan to run unattended in the cloud; while the app is open (or with Express `ENABLE_REMINDER_WORKER=true`), real-time Firestore listeners and client/Express sync continue operating seamlessly.

---

## Running Tests & Production Build

```bash
npm test --prefix client
npm test --prefix server
npm run build --prefix client
```
