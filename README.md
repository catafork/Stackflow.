# Medi Reminder — Care Beyond Distance

React, Vite, React Router, Lucide, Firebase Auth and Firestore. All three roles use the same Node API for authenticated transactions. Use nonclinical test accounts.

## Accounts and interface checks

### Pairing and prescription activation

Sign in with a provisioned role. Invitations work inside Medi Reminder, without a public web link. Share QR images and codes privately. The camera requires browser permission and a secure context such as HTTPS or localhost. You can also choose a saved QR image or enter the ten-character code.

1. **Pharmacist connection** — In Patients, choose Invite patient. The patient opens Family → Scan or enter invitation, checks the pharmacist and chooses Approve pharmacist.
2. **Prescription activation** — Choose an approved patient, prepare one medicine and preview it. Choose Create activation QR. The patient opens Medicines or Family → Scan or enter invitation, checks the displayed prescription and chooses Activate prescription. On desktop use My connections. The existing Confirm and save workflow still saves directly. Do not use both for the same schedule.
3. **Family invitation** — The patient chooses Invite family in My connections. The family member opens Care Circle → Connections, or Connect a patient on first use. Scan or enter invitation, then Send connection request. The patient must approve the named caregiver before monitoring begins.

Invitations expire after 15 minutes or sooner if the first reminder arrives. The issuer can revoke from the QR screen or Profile → Check active invitations. Closing the QR hides the secret without revoking it. The older 16-character patient code remains available separately, and new codes can only be displayed at issuance.

Run `npm run test:invites` against the local Auth and Firestore emulators with the clinical API and demo Vite server running. Deploy the invitations composite index in firestore.indexes.json before using the active invitation list in a cloud project.

### Local reminder worker

After starting the emulators and clinical API as described below, open another terminal in the project root. The worker CLI always targets demo-medi at 127.0.0.1:8080.

- For existing emulator records from before orchestration, run `npm run worker -- --backfill` once with scheduling paused. It pages through 100 records at a time and saves a resumable cursor. New prescriptions already contain their jobs.
- Run `npm run worker` continuously, or `npm run worker -- --once` for one due batch. Stop with Ctrl+C. No scheduled cloud function is deployed.
- In the patient profile, choose Reminder preferences. Check only the monitoring caregivers who should receive unanswered alerts. Automatic family alerts are off by default. A case is shared with the monitoring circle and can be coordinated from Home or Activity. An unconfirmed record alone does not mean the patient skipped medication.
- To reproduce the automation checks, stop the polling process, leave the emulators, API and demo Vite server running, then run `npm run test:reminders` and `npm run test:escalation`. The latter uses Edge. Test scripts advance fictional timestamps to exercise deadlines quickly.

The worker can update Firestore when every browser is closed. It cannot ring a closed phone or send push notifications. Reminders and escalation delays are demonstration controls independent of the prescription.

On phones, use Profile to select English or the partial Nepali interface. Installation is offered there in compatible browsers on secure production builds. Run `npm run build` then `npm run test:pwa` to check the production manifest, icon sizes and worker cache in Edge. For manual static preview use `npm run preview`. Clinical operations also require the authenticated API at /api/clinical. Installation does not enable offline medication updates or guarantee reminders after closing the app.

Use /register to create an email and password account and request one role. The clinical API records the first request in enrollmentRequests/{uid}. This is an application for access. A trusted administrator must independently verify the applicant, including pharmacist qualifications, and provision users/{uid} as described below. Existing accounts can use /login or /recover. Email delivery depends on the Firebase project.

With the demo services and Vite on port 5174 running as described below, run `npm run test:visual` to create fictional emulator fixtures and capture Edge screenshots in qa-screens/. The runner checks eight widths from 320px through 1440px plus 667 × 320 landscape and saves the 360px and 1440px views. Use `node integration/visual.mjs patient` for a targeted pass, or substitute auth, pharmacy or family. Run `npm run test:browser`, `npm run test:patient` and `npm run test:family` for workflow coverage. Keep the dev server running unchanged during reminder tests.

Use **Prepare another medicine** after preview to queue another schedule for the same patient. Each prescription saves separately. Check the saved count and review existing records before retrying an interrupted submission.

## Patient reminders

Keep /patient or /patient/account open, visible and online. Browser reminders cannot guarantee delivery when closed, suspended or backgrounded. There is no push service. Enable sound in the dashboard for an optional chime. A claimed reminder stays available through Respond if its dialog is dismissed or the page reloads. Snooze changes only the next reminder time. An unanswered reminder becomes unconfirmed after one hour from its latest due time when a visible client processes it.

Need Help records a pending request and prepares in-app notifications for approved family connections. It is not an emergency response service. A request can be saved with no recipients. Check the status and recipient message. No background push or SMS is sent automatically.

## Install and start

Run `npm ci` in the repository root. Tested with Node 26, npm 11 and Edge. Vite 7 uses the Rollup WebAssembly override for Windows compatibility. Use `npm run dev` for the public homepage. Without web configuration, /login explains what is missing and protected routes remain closed.

### Local integration without cloud credentials

Use a Java 25+ runtime on PATH for Firebase CLI. From the root, open three PowerShell terminals. Keep these environment variables scoped to their respective processes.

1. Start the isolated demo services with `npm run emulators`. Firestore listens on 8080, Auth on 9099. Data is ephemeral.
2. Start the trusted API.

```powershell
$env:GCLOUD_PROJECT='demo-medi'
$env:FIRESTORE_EMULATOR_HOST='127.0.0.1:8080'
$env:FIREBASE_AUTH_EMULATOR_HOST='127.0.0.1:9099'
npm run api
```

3. Start the demo web client.

```powershell
$env:VITE_USE_EMULATORS='true'
$env:VITE_FIREBASE_PROJECT_ID='demo-medi'
$env:VITE_FIREBASE_API_KEY='demo-key'
$env:VITE_FIREBASE_APP_ID='demo-app'
$env:VITE_FIREBASE_AUTH_DOMAIN='demo-medi.firebaseapp.com'
npm run dev -- --host 127.0.0.1 --port 5174 --strictPort
```

In a fourth terminal run `npm run test:clinical` and `npm run test:browser`. The browser test provisions random isolated email/password accounts, signs in through Firebase Auth and exercises both roles. The scripts target local demo services only. They do not provide a login bypass. Restart the emulators to discard test state.

### Firebase development project

- Use fresh shells without emulator variables. Copy .env.example to .env.local. Enter web config apiKey, authDomain, projectId and appId in the matching VITE_FIREBASE fields. Storage bucket and messaging sender ID are optional. Never put service account keys, passwords or Admin SDK credentials in VITE variables or the repository.
- Enable email/password sign-in and a default Firestore database. Review and publish firestore.rules to your dedicated development database before test data is loaded. Publishing replaces existing rules. No cloud resources are provisioned automatically.
- Review the indexes in firestore.indexes.json against your development project. After Firebase CLI login, deploy the reviewed configuration with `npx firebase deploy --project YOUR_DEVELOPMENT_PROJECT_ID --only firestore:rules,firestore:indexes`. Wait for the indexes to finish building before testing. Do not remove existing indexes used by other modules. This deployment requires an authorized project administrator and was not run here.
- Provision each Firebase Authentication user and create users/{uid} with string role equal to pharmacist, patient or family. Set a trusted displayName to help identify participants. Patient timeZone is optional. Only a trusted administrator can set roles. Teammates integrating sign-in should retain Firebase Auth and the SessionProvider interface.
- On the trusted server configure Firebase Admin Application Default Credentials for the same project outside the repository. Set GCLOUD_PROJECT to the Firebase project ID. Run `npm run api`, then `npm run dev` in another terminal. Vite proxies /api to 127.0.0.1:8787. Never point a real client at the demo API.
- For hosting, build with `npm run build`. Serve dist with SPA fallback and proxy POST /api/clinical to the separately managed API over a trusted connection. Static hosting alone cannot process mutations. Vite preview only serves the built client. Use HTTPS, restrict server identity permissions, review logging, configure rate limits and validate deployment before handling any sensitive data.

## Workflow

Use separate browser profiles. At /patient choose the time zone and generate a single-use code. Share it privately. At /pharmacist open Patients and enter the code. Have the patient check the pharmacist identity and approve. The pharmacist can then choose New schedule, preview and confirm. Medications provides filters, prescription details, history, future edits and discontinuation. Revocation closes pharmacist access. Each role retains its /account child route.

### Family care

Generate a fresh code for each caregiver. Enter it under Connect a patient on /family. The patient reviews and approves the request in My connections. New approvals permit monitoring of historical and future schedules, responses and shared help requests. Existing Phase 3 approvals remain limited to help notices until the patient chooses Enable monitoring in Sharing settings. The patient may separately share a phone number or allow that person to view the caregiver list. Clear the number and save to withdraw phone sharing. Call and SMS links require a compatible device.

Use Connected patients to switch people. Overview and Reports use each patient's time zone. Help lets one caregiver acknowledge a pending request and mark it resolved. Circle allows disconnection. Acknowledging identifies the handler to other monitoring caregivers even when the full caregiver list is private. The patient can revoke access at any time. Any unresolved request owned by a departing caregiver returns to pending.

### Advanced monitoring

The dashboard prioritizes open assistance, unconfirmed reminders, overdue responses, estimated supply gaps and upcoming slots. The other-patient strip shows today's counts and open requests. Timeline filters by local date and status and displays both clocks when zones differ. Expand a dose to review its reminder events. Reports offers daily and rolling seven-day counts, ranges up to 31 dates and per-prescription filters. Select a trend bar to inspect that date. The denominator counts eligible due slots, excluding future and stopped outstanding doses. Unconfirmed means no recorded confirmation.

Prescriptions compares supplied quantity with scheduled quantities for an original course. The first slot beyond that estimate is highlighted within 72 hours or if already past. Actual stock, refills and consumption are unknown. Revised courses have no estimate because a new supply baseline is unavailable.

In Help, acknowledge a case to take ownership. Only the current handler may release it back to pending or resolve it with optional notes. Earlier transitions remain visible in Case history. Medication responses never resolve help. Notifications can be filtered and marked read per recipient. The notification center shows the latest 60 per connection. Delivery outside the app, automated escalation and supply push alerts are not implemented.

### Data and privacy

The browser reads scoped Firestore snapshots and submits clinical commands through the authenticated API. The server writes careEvents with id, actorId, patientId, entityId, scope, type and createdAt in the same transaction as the change. Clinical events are shared with monitoring caregivers. A connection's events are restricted to that patient and the currently authorized caregiver for that connection. Case notes remain on assistanceRequests. Notifications refer to events and current grants. No prior activity is invented for records predating this feature.

The indexes cover patient/time occurrence queries, patient/scope events with optional entity ID, recent history, active prescriptions, assistance by status and recipient/grant notifications. See DEVELOPMENT_PLAN.md for read limits and verification. Firestore uses its in-memory web cache. The app rejects cache-only clinical snapshots. On shared computers select **Shared device** before signing in to restrict Auth persistence to that tab, sign out and close the tab after use. Standard sign-in persists across restarts. Patient filters are kept in component memory and discarded with the grant or session.

## Checks

Run `npm run lint`, `npm test` and `npm run build` from the root. Start the three local demo processes above before the four integration suites. Use only the emulator accounts for tests. The emulators do not validate production composite-index readiness.

- `npm test` runs the route and scheduler tests.
- `npx playwright test --workers=1` uses an unconfigured server on 127.0.0.1:5173. Run `npm run dev -- --host 127.0.0.1 --strictPort` in a clean shell without Firebase settings. Browser tests default to installed Edge. BROWSER_CHANNEL can select another installed Playwright channel.
- `npm run test:clinical` exercises transactions and rules against the local emulator. Expected permission-denied messages come from negative tests.
- `npm run test:browser` requires the three demo processes above.
- `npm run test:patient` uses the same local services and two Edge tabs. Allow up to two minutes for the real scheduled minute. It verifies the stored five-minute snooze and advances the isolated test deadline for reactivation.
- `npm run test:family` uses the same demo processes with fictional patients and caregivers. It checks consent, live reports, private notifications, simultaneous acknowledgement attempts and access removal.
- `npm run build` verifies the browser production bundle. See DEVELOPMENT_PLAN.md for schema, file map and limitations.
