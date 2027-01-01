#!/usr/bin/env bash
# Prepares the Tended Android project from the web frontend and this repository's overlays.
#
# Optional environment:
#   TENDED_VERSION_CODE / TENDED_VERSION_NAME   app version (CI sets these from the run number)
#   TENDED_UPDATE_REPO                          owner/repo whose GitHub releases feed in-app updates
#   TENDED_KEYSTORE_FILE, TENDED_KEYSTORE_PASSWORD, TENDED_KEY_ALIAS, TENDED_KEY_PASSWORD
#                                               release signing key (must stay the same for updates)
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ANDROID_REPO_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
WEB_REPO_DIR="${1:?Pass the checkout directory of homescreative3d-lang/Health-Tracker-App}"
FRONTEND_DIR="$WEB_REPO_DIR/frontend"
APP_ID="com.healthcompanion.android"
export TENDED_UPDATE_REPO="${TENDED_UPDATE_REPO:-homescreative3d-lang/Health-Companion-Android}"

if [[ ! -f "$FRONTEND_DIR/package.json" || ! -f "$FRONTEND_DIR/capacitor.config.ts" ]]; then
  echo "The selected web ref does not contain the expected Tended frontend/Capacitor project." >&2
  exit 1
fi

cd "$FRONTEND_DIR"
npm install

# Retain the previous application ID; debug-signature changes may still require reinstalling.
python3 - <<'PY'
from pathlib import Path

config = Path("capacitor.config.ts")
source = config.read_text(encoding="utf-8")
old = 'appId: "app.tended.care"'
new = 'appId: "com.healthcompanion.android"'
if old not in source and new not in source:
    raise SystemExit("Could not identify the Capacitor appId in capacitor.config.ts")
config.write_text(source.replace(old, new), encoding="utf-8")
PY

# ---- Android-owned web overlay (native alarms, session hand-off, App updates & alarms entry) ----
# Files keep the web modules' exported API, so screens and hooks are unchanged.
python3 "$ANDROID_REPO_DIR/scripts/apply_android_ui.py" "$FRONTEND_DIR"
cp -R "$ANDROID_REPO_DIR/web-overlay/src/." "$FRONTEND_DIR/src/"
python3 - <<'PY'
from pathlib import Path

p = Path("src/screens/hub/Profile.tsx")
s = p.read_text(encoding="utf-8")
if "TendedNative.openAppSettings" not in s:
    anchors = [
        ("  Bell,\n", "  Bell,\n  Smartphone,\n"),
        ('import { FeatureFlagsDialog } from "../modals/FeatureFlagsDialog";\n',
         'import { FeatureFlagsDialog } from "../modals/FeatureFlagsDialog";\n'
         'import { isAndroidApp, TendedNative } from "../../native/tendedNative";\n'),
        ("        {app.isSystemAdmin && (\n          <ProfileAction\n",
         "        {isAndroidApp() && (\n"
         "          <ProfileAction\n"
         "            icon={<Smartphone size={20} />}\n"
         "            title=\"App updates & alarms\"\n"
         "            text=\"Check for updates, test an alarm, make alarms reliable\"\n"
         "            onClick={() => void TendedNative.openAppSettings()}\n"
         "          />\n"
         "        )}\n"
         "        {app.isSystemAdmin && (\n          <ProfileAction\n"),
    ]
    if all(a in s for a, _ in anchors):
        for a, b in anchors:
            s = s.replace(a, b, 1)
        p.write_text(s, encoding="utf-8")
        print("Added 'App updates & alarms' to the Profile screen")
    else:
        # Not fatal: the screen is still reachable by long-pressing the app icon.
        print("::warning::Profile.tsx changed; 'App updates & alarms' entry not added (launcher shortcut still works)")
PY

npm run build
npx cap sync android

RES="$FRONTEND_DIR/android/app/src/main/res"
MAIN="$FRONTEND_DIR/android/app/src/main"

# ---- Native overlay: Java sources and resources ----
rm -f "$MAIN/java/app/tended/care/MainActivity.java"
cp -R "$ANDROID_REPO_DIR/native/app/src/main/java/." "$MAIN/java/"

# Remove Capacitor placeholder artwork. drawable-v24/ic_launcher_foreground.xml in particular
# outranks any drawable/ icon on API 24+, which is why the placeholder icon kept appearing.
rm -f "$RES/drawable-v24/ic_launcher_foreground.xml" "$RES/drawable/ic_launcher_background.xml"
find "$RES" -type f \( -name 'ic_launcher*.png' -o -name 'ic_launcher*.webp' -o -name 'splash.png' \) -delete
rm -f "$RES/mipmap/ic_launcher.xml" "$RES/mipmap/ic_launcher_round.xml" "$RES/drawable/ic_launcher_foreground.xml"
cp -R "$ANDROID_REPO_DIR/native/app/src/main/res/." "$RES/"

# Launcher icon, round icon, adaptive foreground and splash icon, rendered from the app's own logo.
python3 "$ANDROID_REPO_DIR/scripts/generate_brand_assets.py" "$FRONTEND_DIR/public/tended-icon.svg" "$RES"

# App name everywhere Android shows it (installer, launcher, settings), plus the update feed.
python3 - <<'PY'
import os
from pathlib import Path
repo = os.environ["TENDED_UPDATE_REPO"]
p = Path("android/app/src/main/res/values/strings.xml")
p.write_text(f"""<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="app_name">Tended</string>
    <string name="title_activity_main">Tended</string>
    <string name="package_name">com.healthcompanion.android</string>
    <string name="custom_url_scheme">app.tended.care</string>
    <string name="tended_update_manifest_url" translatable="false">https://github.com/{repo}/releases/latest/download/update.json</string>
</resources>
""", encoding="utf-8")
PY

# ---- Manifest: permissions and native components ----
python3 - <<'PY'
from pathlib import Path

p = Path("android/app/src/main/AndroidManifest.xml")
s = p.read_text(encoding="utf-8")
if "TendedJobService" not in s:
    permissions = """
    <!-- Tended native layer: exact alarms (alarm-clock style), full-screen alarm over the lock
         screen and other apps, battery-optimisation request, background refresh and self-updates. -->
    <uses-permission android:name="android.permission.USE_EXACT_ALARM" />
    <uses-permission android:name="android.permission.USE_FULL_SCREEN_INTENT" />
    <uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW" />
    <uses-permission android:name="android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />
    <uses-permission android:name="android.permission.UPDATE_PACKAGES_WITHOUT_USER_ACTION" />
"""
    for perm in ["POST_NOTIFICATIONS", "SCHEDULE_EXACT_ALARM", "RECEIVE_BOOT_COMPLETED", "VIBRATE", "WAKE_LOCK"]:
        if f"android.permission.{perm}" not in s:
            permissions += f'    <uses-permission android:name="android.permission.{perm}" />\n'
    components = """
        <activity
            android:name=".alarms.AlarmActivity"
            android:exported="false"
            android:directBootAware="true"
            android:excludeFromRecents="true"
            android:launchMode="singleInstance"
            android:showWhenLocked="true"
            android:turnScreenOn="true"
            android:taskAffinity="app.tended.care.alarm"
            android:theme="@style/TendedNativeScreen" />
        <activity
            android:name=".AppSettingsActivity"
            android:exported="true"
            android:label="App updates &amp; alarms"
            android:theme="@style/TendedNativeScreen" />
        <receiver android:name=".alarms.AlarmReceiver" android:exported="false" android:directBootAware="true" />
        <receiver android:name=".alarms.AlarmActionReceiver" android:exported="false" android:directBootAware="true" />
        <receiver android:name=".alarms.SystemEventsReceiver" android:exported="true" android:directBootAware="true">
            <intent-filter>
                <action android:name="android.intent.action.LOCKED_BOOT_COMPLETED" />
                <action android:name="android.intent.action.BOOT_COMPLETED" />
                <action android:name="android.intent.action.QUICKBOOT_POWERON" />
                <action android:name="android.intent.action.MY_PACKAGE_REPLACED" />
                <action android:name="android.intent.action.TIME_SET" />
                <action android:name="android.intent.action.TIMEZONE_CHANGED" />
                <action android:name="android.app.action.SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED" />
            </intent-filter>
        </receiver>
        <receiver android:name=".update.UpdateStatusReceiver" android:exported="false" />
        <receiver android:name=".update.DownloadReceiver" android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.DOWNLOAD_COMPLETE" />
            </intent-filter>
        </receiver>
        <service
            android:name=".TendedJobService"
            android:exported="false"
            android:permission="android.permission.BIND_JOB_SERVICE" />
"""
    activity = 'android:name=".MainActivity"'
    if activity not in s or "</application>" not in s:
        raise SystemExit("AndroidManifest.xml: MainActivity or </application> not found")
    s = s.replace(activity, activity + '\n            android:windowSoftInputMode="adjustResize"', 1)
    launcher = '<category android:name="android.intent.category.LAUNCHER" />\n            </intent-filter>'
    if launcher in s:
        s = s.replace(launcher, launcher + '\n            <meta-data android:name="android.app.shortcuts" android:resource="@xml/tended_shortcuts" />', 1)
    s = s.replace('<uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM" />',
                  '<uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM" android:maxSdkVersion="32" />')
    s = s.replace("</application>", components + "    </application>", 1)
    s = s.replace("</manifest>", permissions + "\n</manifest>", 1)
    p.write_text(s, encoding="utf-8")
PY

# ---- Gradle: package id, version and release signing ----
python3 - <<'PY'
from pathlib import Path

gradle = Path("android/app/build.gradle")
source = gradle.read_text(encoding="utf-8")
old = 'applicationId "app.tended.care"'
new = 'applicationId "com.healthcompanion.android"'
if old in source:
    source = source.replace(old, new)
elif new not in source:
    raise SystemExit("Could not identify the Android applicationId in app/build.gradle")

# Google sign-in (GoogleSignIn.java).
if "androidx.credentials" not in source:
    if "dependencies {\n" not in source:
        raise SystemExit("Could not find dependencies in app/build.gradle")
    source = source.replace("dependencies {\n", """dependencies {
    implementation "androidx.credentials:credentials:1.3.0"
    implementation "androidx.credentials:credentials-play-services-auth:1.3.0"
    implementation "com.google.android.libraries.identity.googleid:googleid:1.1.1"
""", 1)

if "TENDED_VERSION_CODE" not in source:
    import re
    source = re.sub(r"versionCode \d+", 'versionCode((System.getenv("TENDED_VERSION_CODE") ?: "1") as Integer)', source, count=1)
    source = re.sub(r'versionName "[^"]*"', 'versionName(System.getenv("TENDED_VERSION_NAME") ?: "1.0-dev")', source, count=1)
    signing = """
    signingConfigs {
        tended {
            def ks = System.getenv("TENDED_KEYSTORE_FILE")
            if (ks) {
                storeFile file(ks)
                storePassword System.getenv("TENDED_KEYSTORE_PASSWORD")
                keyAlias System.getenv("TENDED_KEY_ALIAS")
                keyPassword System.getenv("TENDED_KEY_PASSWORD")
            }
        }
    }
    buildTypes {"""
    if "    buildTypes {" not in source:
        raise SystemExit("Could not find buildTypes in app/build.gradle")
    source = source.replace("    buildTypes {", signing, 1)
    source = source.replace(
        "        release {\n",
        "        release {\n            if (System.getenv(\"TENDED_KEYSTORE_FILE\")) signingConfig signingConfigs.tended\n",
        1,
    )
gradle.write_text(source, encoding="utf-8")
PY

echo "Prepared Tended Android package from web frontend at $(git -C "$WEB_REPO_DIR" rev-parse --short HEAD)"
