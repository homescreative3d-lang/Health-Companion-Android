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

## Android-native alarms (no missed reminders)

The web app's `nativeAlarms.ts` and `tokenStore.ts` are replaced at build time by Android-owned
versions in `web-overlay/` (same exported API, so no screen changes). They hand the alarm
schedule and session to the native layer in `native/`, which:

- **Stores every alarm on the device** (device-protected storage), so alarms survive the app being
  closed or swiped away, app updates, and reboots — including a reboot overnight before the phone
  is unlocked (`LOCKED_BOOT_COMPLETED`).
- **Rings with `AlarmManager.setAlarmClock`**, Android's most reliable alarm type (exact, fires in
  Doze, shows the next alarm on the lock screen). Clock and time-zone changes reschedule alarms.
- **Shows a full-screen alarm over the lock screen** with an insistent sound on the alarm stream,
  plus **Taken / Snooze 5 min / Dismiss**. "Taken" records the dose through the API directly.
- **Refreshes today's and tomorrow's doses in the background every hour** (and after each alarm),
  so alarms keep coming even if the app is not opened for days.
- **Reports missed reminders** that passed while the phone was off.
- **Checks phone settings that silence alarms** (notifications, alarm channel, exact alarms,
  full-screen alarms, battery optimisation) and links straight to each fix. Signed-in users are
  reminded at most every 3 days while something needs fixing.

Open **Profile → App updates & alarms** (or long-press the Tended icon) to review these
settings and ring a test alarm. Delivery still depends on the user not force-stopping the app
and the OEM's battery policies; verify on physical devices (including Samsung) while
foregrounded, backgrounded, locked and after reboot. An alarm is a reminder, not a medication
administration record.

## In-app updates

Every change merged to `main` (in this repository or the web frontend) builds a signed APK and
publishes a GitHub release `v1.0.<run>` with `Tended-<version>.apk` and `update.json`. The app:

- checks `releases/latest/download/update.json` **every 6 hours** in the background and installs
  new versions automatically (can be switched off), and
- has a **Check for updates** button in **Profile → App updates & alarms**.

Downloads are verified against the SHA-256 in `update.json` and installed with Android's
PackageInstaller. Android asks the user to allow "Install unknown apps" for Tended and to confirm
the first update; from Android 12 later updates install without a prompt.

Web frontend changes are picked up by a 3-hourly scheduled run (skipped when nothing changed). To
release immediately after a web merge, have the web repository send a `repository_dispatch` of
type `web-main-updated` to this repository.

### One-time setup: release signing key (required for updates)

Android only installs an update signed with the same key as the installed app. Run
`bash scripts/create-signing-key.sh` once on your computer and add the four secrets it prints
(`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`,
`ANDROID_KEY_PASSWORD`). Without them CI still builds a debug APK but publishes no update. Phones
with an earlier debug build need to uninstall it and install the first signed release once.

## App name, icon and splash

The installer, launcher and settings show **Tended**. The launcher icon (legacy, round and
adaptive), and the splash screen are rendered at build time from the web app's own
`frontend/public/tended-icon.svg` by `scripts/generate_brand_assets.py`, and Capacitor's
placeholder artwork is removed (its `drawable-v24` foreground used to override the Tended icon).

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

