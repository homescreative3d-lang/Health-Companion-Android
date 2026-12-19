# Android product integration

## Architecture decision

The Android product is a Capacitor application that packages the **same Tended frontend** used by the web product. This replaces the earlier reduced Jetpack Compose prototype as the delivery UI. The decision is intentional: the web application already contains the full feature set, polished visual system, SVG illustrations, animations, onboarding and responsive layouts. Reimplementing those screens independently in Compose created feature and visual drift.

### Repository responsibilities

- `Health-Tracker-App/frontend` is the UI and feature source of truth. The Android build checks it out read-only and packages its production bundle.
- `Health-Companion-Android` owns Android packaging, build automation, Android-specific overrides, artifact delivery and device validation.
- The ASP.NET backend remains the shared domain/API source of truth.

The Android workflow runs `npm ci`, `npm run build`, `npx cap sync android`, then Gradle tests and APK assembly. A workflow-dispatch input can pin a web branch, tag or commit for reproducibility. The package ID is aligned to `com.healthcompanion.android` to retain the earlier Android app identity.

## Feature parity

The package carries the web app's current feature surfaces:
- Auth and onboarding, Today, patient context, dose actions and calendar.
- Medicine CRUD/wizard, prescription import and scan, pause/resume, reschedule, refill and stock planner.
- Dose history, activity log, medical records/timeline and patient details.
- Family/caregiver management, invitations, notifications and account settings.
- Brand system, animated splash, illustrated artwork, empty states, motion and responsive tablet/mobile layouts.

API feature flags and server-side authorisation continue to determine which features are available. Do not add mock enterprise functionality to make a screen appear complete.

## Reminder delivery

The frontend uses Capacitor Local Notifications when running natively. Android receives local notification schedules through the OS, allowing reminders to be delivered when the WebView is backgrounded or the screen is locked. The project includes exact-alarm permission, notification permission, four bundled tones and a custom Tended status icon.

Important validation cases:
1. Permission granted and denied (Android 13+ notification permission).
2. Exact alarm access granted and revoked.
3. App foreground, background, process killed and device locked.
4. Device reboot and app update.
5. Dose taken/skipped/rescheduled elsewhere; obsolete local reminders must be reconciled.
6. Tone, vibration, DND and Samsung battery optimisation settings.

No Android app can promise delivery if the user force-stops the app, disables notifications, revokes exact-alarm access, or the device/OEM suppresses background activity. Provide clear permission guidance and verify actual delivery on hardware.

## Enterprise boundary

The existing web product's Enterprise entry is included, but the backend must provide organisation tenants, memberships, seat entitlements, role-based access, patient assignments, administration records and immutable audit events before hospital use. The client must never enforce tenant isolation by itself. The initial 4-seat, 10-seat and custom-seat commercial plans remain product packaging proposals until billing and subscription APIs exist.

## Release gates

- Build and unit tests pass in GitHub Actions.
- Verify the APK is installable and inspect package identity.
- Test the complete feature set on a physical Android phone and tablet.
- Confirm all actions use the existing API and return correct server state.
- Test alarm scheduling and notification actions across lifecycle states.
- Complete security, accessibility, privacy and clinical workflow review before hospital pilots.
