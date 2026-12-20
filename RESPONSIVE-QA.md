# Medi Reminder responsive review

Start with 320 × 568 and 375 × 812. Check long names, large type, keyboard focus and the final control above the bottom navigation before moving to wider screens.

## Page checklist

| Area | Layout changes and checks |
| --- | --- |
| Login, registration, password reset | Fit labels, validation and password controls. Register with test data and verify through the local emulator. |
| Dashboard | Keep the add action visible, collapse redundant self selection and show progress in two columns on narrow screens. |
| Medicines, add, history | Wrap actions and schedules, stack form fields, contain tables and preview an image in the AI scanner without submitting. |
| Reminders | Keep tabs legible and dose actions reachable. Check taken, skipped and snooze with the component tests. |
| Reports and analytics | Separate the title from export actions, resize charts and keep tabular data inside its own scroller. |
| Medical reports | Check long filenames, local preview, scrolling dialogs and summary tabs. |
| Family, profile and emergency | Fit invitation and contact forms, permission controls and long identities. |
| Messages and notifications | Keep search icons inside fields, keep the composer separate from messages and constrain popovers. |
| Refills and settings | Use compact totals and wrap settings categories without a horizontal strip. |
| Pharmacist and administrator | Check the shared header, summary cards, import dialog and table boundaries. |

## Verification

Edge headless viewport checks covered the entry screens and main routes above at 320, 375, 390, 430, 768, 1024, 1366 and 1440 CSS pixels. The 768px check used a short 360px landscape viewport. No document-level horizontal overflow was detected in the sampled states. The last progress and tab refinements received focused 320px and 375px checks.

The local demo uses Firebase Auth and Firestore emulators. Use fictional data only. The menu closes on Escape and navigation. The upload, medicine import, family invitation and emergency dialogs were opened at 320px. The two image workflows used local preview files. No medical data was submitted for AI processing.

## Remaining manual coverage

Use authorized test fixtures for populated medicine details, connected family workspaces, live conversations, calls, populated admin tables and long AI results. The local admin list read was denied. Verify physical keyboards, camera capture, real phone safe areas, push delivery and alarm behavior on target hardware. Check PDF rendering on iOS and Android. Browser viewport tests cannot establish those behaviors.
