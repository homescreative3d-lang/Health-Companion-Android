# Tended Android

Android distribution and native integration repository for **Tended**. The complete product UI and feature implementation live in the existing Tended web frontend; this repository packages that experience as an Android application through Capacitor and owns the Android build pipeline/configuration.

This is deliberate: Android must not ship a reduced, separately reimplemented version of the working web product. The Android APK includes the same responsive Tended interface, brand mark, animated splash, illustrations, onboarding, account and care workflows, and feature screens that are built from the web frontend.

## Source-of-truth boundaries

- **Web product (read-only build input):** `homescreative3d-lang/Health-Tracker-App/frontend`. It supplies the current Tended UI, API workflows, illustrations, styling, and Capacitor Local Notifications integration.
- **Android product delivery (this repository):** owns the Android packaging workflow, Android-specific configuration/overrides, internal APK artifacts, and Android validation. Do not implement Android-only UI or native changes in the web repository.
- **Backend:** existing ASP.NET API remains the source of truth for accounts, patients, medicines, doses, history, records, family access and notifications.

The Android workflow checks out the web repository at a selected ref, runs its TypeScript/Vite production build, synchronises Capacitor Android plugins/assets, and builds the APK. The default web ref is `main`; manual workflow runs can pin a branch, tag or commit.

## Feature parity included from the web product

The packaged UI includes the current web experience, including:
- Tended brand, logo mark, animated splash, responsive layouts and illustrated empty states / medicine artwork.
- Sign-in, sign-up, password recovery/reset and onboarding.
- Today dashboard, patient context/switching, dose actions, dose rescheduling and calendar.
- Medicine management, medicine wizard, prescription import/scanning, pause/resume, refill trail and stock planning.
- Dose history, activity/change history, medical timeline and patient details.
- Family management, caregiver sharing, invitations and notification inbox.
- Reminder/alarm settings, notification settings, guide and account/profile management.

Feature availability continues to follow the backend feature flags, access rules and user permissions. A screen is not considered production-ready merely because it is visible; API-backed actions must be validated against the live service.

## Android-native reminder behaviour

The web app already integrates Capacitor Local Notifications. On Android it schedules OS-level local notifications for upcoming medicine reminder slots, rather than relying only on a JavaScript timer while the app is open. The Android package includes:
- Exact-alarm and notification permission declarations.
- Local Notifications plugin synchronisation.
- Four bundled alarm tones (chime, beep, bells and pulse).
- Tended notification icon and colour.
- Alarm scheduling with idle allowance and user-selected vibration/tone preferences.
- Native notification actions registered by the Tended reminder layer.

Delivery still depends on Android permission state, notification-channel settings, Do Not Disturb, battery policies and OEM behaviour. Validate alarm delivery on physical devices (including Samsung) while foregrounded, backgrounded, locked and after reboot. An alarm is a reminder, not a medication administration record.

## Build

The GitHub Actions workflow builds the web frontend and packages it into the Android app. To run locally:

1. Check out this repository and `homescreative3d-lang/Health-Tracker-App`.
2. Install Node 22, JDK 17 and Android SDK build tools.
3. Run `bash scripts/build-android.sh /path/to/Health-Tracker-App`.
4. Run `./gradlew testDebugUnitTest assembleDebug` from `Health-Tracker-App/frontend/android`.

The workflow uploads an internal debug APK and SHA-256 checksum as a GitHub Actions artifact. It does not publish to Google Play.

## Enterprise status

The Android package carries the web product's current Enterprise entry and any enterprise screens that are already backed by the API. It does **not** invent missing organisation/tenant, staff seat, role, patient assignment, billing or clinical administration APIs. Hospital production use remains gated on server-side tenant isolation, role enforcement, assignment validation, audit coverage and clinical workflow review.

## Delivery checklist

- [x] Dedicated Android repository and isolated Android delivery pipeline.
- [x] Package the full web UI instead of shipping a reduced Compose prototype.
- [x] Preserve existing Android package ID for app identity continuity.
- [x] Include native Capacitor local-notification integration and alarm assets.
- [ ] CI build and TypeScript + Android unit-test validation on this branch.
- [ ] Physical-device verification on Samsung S25 Ultra: install/update, login, camera/file flows, notification permissions, exact alarm delivery, locked-screen behaviour and reboot.
- [ ] Verify every API-backed feature against the deployed backend.
- [ ] Enterprise server capabilities and hospital pilot readiness.


## Internal APK updates

Internal APK builds can check GitHub prereleases for a newer Tended APK when the app is opened (at most once every 12 hours). If one is available, Tended offers to download it, then opens Android's package installer. Android requires the user to approve installation; this is not a silent install. The app data and login state are retained when Android accepts an in-place update signed with the same signing key.

For secure, repeatable in-place updates, configure these **GitHub Actions repository secrets** before publishing the first installable internal release:

- `TENDED_ANDROID_KEYSTORE_BASE64`: base64-encoded Android signing keystore.
- `TENDED_ANDROID_KEYSTORE_PASSWORD`: keystore password.
- `TENDED_ANDROID_KEY_ALIAS`: signing key alias.
- `TENDED_ANDROID_KEY_PASSWORD`: key password.

Keep the keystore and passwords backed up securely. Never commit them to the repository. Every installable internal release must use this same key. The workflow publishes signed `Tended-internal.apk` files as GitHub prereleases named `internal-v<run number>`; the installed app checks these prereleases for updates. If signing secrets are absent, CI still creates a debug APK artifact for testing, but it does not publish an update release because debug signing keys are not stable between GitHub runners.

**Migration note:** an app previously installed from an ephemeral GitHub Actions debug APK cannot be updated in place by the new stable-signed APK. Install the first stable-signed internal build once (Android may require uninstalling the old debug build first); subsequent releases can update in place and preserve app data. Back up any local-only data before that one-time migration.
