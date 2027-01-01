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
- **Shows a full-screen alarm over the lock screen and over other apps** with an insistent sound on the alarm stream,
  plus **Taken / Snooze 5 min / Dismiss**. "Taken" records the dose through the API directly.
  Everything due at one moment rings as one alarm, and one tap answers it. Dismissing an early
  reminder also stops its repeats, but the dose still rings at its own time.
  Over the lock screen and with the screen off this is Android's full-screen alarm. While another app is in
  use Android shows only a banner, so the person allows "Display over other apps" once. Until then the
  banner rings. The screen ignores touches for its first 0.8 seconds, so that typing can't record a dose.
- **Sets 31 days of reminders at once**, worked out on the phone. They come with or without a connection,
  in alarm and in notification mode. Android allows 500 per app, so the nearest 400 are set and the rest
  follow. An ended session never removes them; only signing out does.
- **Checks itself every hour, offline too**, and collects changes made on other phones when online.
  If reminders are about to run out it asks the person to open the app. After a restart it tells
  them which doses were missed while the phone was off.
- **Checks phone settings that silence alarms** (notifications, alarm channel, exact alarms,
  full-screen alarms, display over other apps, battery optimisation) and links straight to each fix. Signed-in users are
  reminded at most every 3 days while something needs fixing.

Open **More → Settings → App updates & alarms** (or long-press the Tended icon) to review these
settings and ring a test alarm. Delivery still depends on the user not force-stopping the app
and the OEM's battery policies; verify on physical devices (including Samsung) while
foregrounded, backgrounded, locked and after reboot. An alarm is a reminder, not a medication
administration record.

## Android screens

The app has its own screens in this repository. The server rules stay the web app's.

- `web-overlay/src/android/screens/`: one file per screen. `index.tsx` says which screen opens for which
  address. Any address it doesn't list shows the web app's own screen with the Android bar on top.
- `web-overlay/src/android/`: shared parts, styles, draggable sheets, tour, sharing and display settings.
- `web-overlay/src/android/back.ts`: what the phone's Back button does. It leaves the app only from Today.
- `scripts/apply_android_ui.py`: connects them to the web app at build time and makes the dark colours.

If the web app changes a line the script looks for, the build stops and names the file. Phones keep the
last release until the script is updated.

Blood pressure and sugar are stored as health records (type `lab`) with a fixed title, so they need no
server change. Staff accounts made by a care home open the care home only.

## Data on the phone, offline and sync

`web-overlay/src/android/device/` keeps a copy of everybody's data on the phone, fetched right after the
first sign-in. Screens read from that copy, so they open at once, also when the server is slow or asleep
(`engine.ts` follows the same rules as the server). The server is asked in the background, and the screens
change when it knows something newer.

Changes go to the server first. If it doesn't answer within 1.5 seconds, the phone applies them, keeps them
in line and sends them in the background. Someone who records a dose that another person just gave is told
not to give it again. An app update starts only when nothing is waiting, or after asking.

- Each change has an id, so the server never counts one twice, and keeps the time the person tapped.
- Two people record the same dose: the first stays, both are in the change history, and both are told.
- Two people edit a medicine: different details are merged; for the same detail the server's stays and
  the person is asked. Refills add up. A removed medicine stays removed.
- People on their own can switch sync off in Settings. Being in a family or care home keeps it on.

This needs the server's `/api/sync`. Without it the app works as before, online only, and sets two weeks
of reminders instead of 31 days.

## In-app updates

Every change merged to `main` (in this repository or the web frontend) builds a signed APK and
publishes a GitHub release `v1.0.<run>` with `Tended-<version>.apk` and `update.json`. The app:

- checks `releases/latest/download/update.json` **every 6 hours** and asks whether to download and
  install a new version (people can choose **Update without asking**), and
- has a **Check for updates** button in **More → Settings → App updates & alarms**, which shows the
  progress and any problem Android reports.

Android's DownloadManager does the download, so it carries on with Tended closed. When it ends, the app
verifies the file and hands it to Android, also with Tended closed.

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

