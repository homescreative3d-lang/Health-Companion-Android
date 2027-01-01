# Android native overrides

This directory is the Android-owned overlay applied by `scripts/build-android.sh` after Capacitor sync.

- `MainActivity.java`: Capacitor host. Branded splash, light system bars with the web app laid out between them (and above the keyboard), WebView polish, notification-permission request and the alarm-setup prompt.
- `TendedNativePlugin.java`: `TendedNative` Capacitor plugin used by `web-overlay/` (alarm schedule, session, App updates & alarms screen, update check).
- `GoogleSignIn.java`: Android's Google account picker, used by `web-overlay/src/lib/googleAuth.ts` in place of Google's web button.
- `alarms/`: on-device alarm store, `setAlarmClock` scheduling, full-screen alarm, Taken/Snooze actions, reboot/update/time-change restore, missed-alarm report and background dose sync.
- `update/`: in-app updates from GitHub releases (download, SHA-256 check, PackageInstaller).
- `AppSettingsActivity.java`: native "App updates & alarms" screen (reliability checklist, test alarm, auto-update toggle, Check for updates).
- `res/`: themes, colours, adaptive icon definitions and launcher shortcut. Icon bitmaps are rendered at build time from the web app's logo.

`web-overlay/src` replaces `src/lib/nativeAlarms.ts` and `src/api/tokenStore.ts` in the temporary web checkout (same exports), replaces `src/lib/googleAuth.ts`, and adds `src/native/tendedNative.ts`; the build also adds an "App updates & alarms" row to the Profile screen. Nothing is committed to the web repository.
