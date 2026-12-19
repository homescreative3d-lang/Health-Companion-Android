# Health Companion Android

Native Android client for Health Companion, supporting two product modes:

- **Individual** — personal medicine schedules, reminders and dose history.
- **Enterprise** — organisation-scoped patient care, staff roles, assignments and medication administration workflows.

This repository is intentionally separate from the existing React/.NET application. The current API is reused for supported individual endpoints; enterprise endpoints will be added to the backend as a separately versioned capability.

## Product principles

1. Reliable local medicine reminders must not depend on a WebView or a foreground JavaScript polling loop.
2. A reminder is not a clinical administration record. Enterprise administration requires an authenticated staff member, patient assignment, explicit action and an audit event.
3. All enterprise data is tenant-scoped and protected by server-side authorisation. Client-side role checks are only for presentation.
4. Offline reminders use locally persisted schedules. Cloud sync is best-effort and never the only mechanism for an already-confirmed local reminder.
5. Android exact-alarm and notification permissions are requested transparently; delivery is subject to Android and device-vendor restrictions.

## Planned stack

- Kotlin, Jetpack Compose, Material 3
- Room for local schedule cache and pending reminder state
- AlarmManager + BroadcastReceiver for time-critical reminders
- Boot receiver to restore scheduled alarms after reboot
- WorkManager for deferrable sync (not exact reminder delivery)
- Retrofit/OkHttp for the existing ASP.NET API

## Existing API integration

The current API exposes (among others):

- `POST /api/auth/login`, `POST /api/auth/register`, `GET /api/auth/me`
- `GET /api/patient/all`
- `GET /api/medicines?patientId={id}`
- `GET /api/doses?date=YYYY-MM-DD&patientId={id}`
- `POST /api/doses/{id}/taken`, `POST /api/doses/{id}/skip`, `POST /api/doses/{id}/undo`

The API's existing dose action window and patient access rules remain authoritative. Enterprise endpoints, organisation membership and seat enforcement must be implemented server-side before enabling hospital production use.

## Current native app surface\n\nThe current Android branch includes the Tended brand mark and colour theme, Individual / Enterprise entry selection, Individual sign-in, a Today dashboard with dose progress and Taken / Skip / Undo actions, medicine list, seven-day dose history, profile and sign-out. Enterprise is currently an information/entry surface only; staff authentication, organisation management, patient assignment and administration audit workflows are not yet enabled.\n\n## Initial development

Open this project in the latest stable Android Studio with JDK 17. The Gradle wrapper will be added with the first local Android Studio setup. Set the API base URL using a local Gradle property or build configuration; do not commit production credentials.

## Roadmap

- [x] Separate native Android repository and product architecture baseline
- [x] Native app shell and Individual / Enterprise mode selection
- [x] Authentication and existing individual API integration
- [x] Room-backed medicine schedule cache
- [x] Exact alarm permission flow, notification channel and reminder receiver
- [x] Reboot restoration baseline (dose actions from the app; notification action buttons remain to be completed)
- [ ] Enterprise organisation, role and seat APIs
- [ ] Staff and patient workflows
- [ ] Web manager console and subscription billing
- [ ] Security, accessibility, clinical workflow and pilot validation

See [docs/PRODUCT_ARCHITECTURE.md](docs/PRODUCT_ARCHITECTURE.md) for the product and rollout plan.
