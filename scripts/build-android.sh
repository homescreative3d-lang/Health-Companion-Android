#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ANDROID_REPO_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
WEB_REPO_DIR="${1:?Pass the checkout directory of homescreative3d-lang/Health-Tracker-App}"
FRONTEND_DIR="$WEB_REPO_DIR/frontend"
APP_ID="com.healthcompanion.android"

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

npm run build
npx cap sync android

# Apply Android-owned native overrides from this repository after Capacitor sync.
cp "$ANDROID_REPO_DIR/native/app/src/main/java/app/tended/care/MainActivity.java" \
  "$FRONTEND_DIR/android/app/src/main/java/app/tended/care/MainActivity.java"

# Capacitor's checked-in scaffold uses its original app ID; align the Gradle package
# with the app ID above without changing the namespace of the Java bridge activity.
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
gradle.write_text(source, encoding="utf-8")
PY

# Replace placeholder launcher artwork with the Tended four-compartment mark.
# These resources are written only into the temporary packaging checkout.
RES="$FRONTEND_DIR/android/app/src/main/res"
mkdir -p "$RES/drawable" "$RES/mipmap" "$RES/mipmap-anydpi-v26" "$RES/values"
cat > "$RES/drawable/ic_launcher_foreground.xml" <<'XML'
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp" android:height="108dp"
    android:viewportWidth="64" android:viewportHeight="64">
    <path android:fillColor="#F2A93B" android:pathData="M10,10h20.5v20.5h-20.5z" />
    <path android:fillColor="#2FA37A" android:pathData="M33.5,10h20.5v20.5h-20.5z" />
    <path android:fillColor="#E8735A" android:pathData="M10,33.5h20.5v20.5h-20.5z" />
    <path android:fillColor="#5B6BE0" android:pathData="M33.5,33.5h20.5v20.5h-20.5z" />
    <path android:fillColor="#00000000" android:strokeColor="#FFFFFF"
        android:strokeWidth="6" android:strokeLineCap="round"
        android:strokeLineJoin="round" android:pathData="M19,33.5L28.5,43L46,22" />
</vector>
XML
cat > "$RES/values/tended_launcher_colors.xml" <<'XML'
<resources><color name="tended_launcher_background">#0F2A33</color></resources>
XML
cat > "$RES/mipmap-anydpi-v26/ic_launcher.xml" <<'XML'
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/tended_launcher_background"/>
    <foreground android:drawable="@drawable/ic_launcher_foreground"/>
</adaptive-icon>
XML
cat > "$RES/mipmap-anydpi-v26/ic_launcher_round.xml" <<'XML'
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/tended_launcher_background"/>
    <foreground android:drawable="@drawable/ic_launcher_foreground"/>
</adaptive-icon>
XML
cat > "$RES/mipmap/ic_launcher.xml" <<'XML'
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="64dp" android:height="64dp"
    android:viewportWidth="64" android:viewportHeight="64">
    <path android:fillColor="#0F2A33" android:pathData="M0,0h64v64h-64z" />
    <path android:fillColor="#F2A93B" android:pathData="M10,10h20.5v20.5h-20.5z" />
    <path android:fillColor="#2FA37A" android:pathData="M33.5,10h20.5v20.5h-20.5z" />
    <path android:fillColor="#E8735A" android:pathData="M10,33.5h20.5v20.5h-20.5z" />
    <path android:fillColor="#5B6BE0" android:pathData="M33.5,33.5h20.5v20.5h-20.5z" />
    <path android:fillColor="#00000000" android:strokeColor="#FFFFFF"
        android:strokeWidth="6" android:strokeLineCap="round"
        android:strokeLineJoin="round" android:pathData="M19,33.5L28.5,43L46,22" />
</vector>
XML
cp "$RES/mipmap/ic_launcher.xml" "$RES/mipmap/ic_launcher_round.xml"

# Use the Tended name in Android's installer and launcher.
python3 - <<'PY'
from pathlib import Path
p = Path("android/app/src/main/res/values/strings.xml")
p.parent.mkdir(parents=True, exist_ok=True)
p.write_text("""<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="app_name">Tended</string>
    <string name="title_activity_main">Tended</string>
    <string name="package_name">com.healthcompanion.android</string>
    <string name="custom_url_scheme">app.tended.care</string>
</resources>
""", encoding="utf-8")
PY

echo "Prepared Tended Android package from web frontend at $(git -C "$WEB_REPO_DIR" rev-parse --short HEAD)"

# Permit the app to hand downloaded, user-approved APK updates to Android's package installer.
python3 - <<'PY'
from pathlib import Path
manifest = Path("android/app/src/main/AndroidManifest.xml")
source = manifest.read_text(encoding="utf-8")
permission = '    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />'
if "android.permission.REQUEST_INSTALL_PACKAGES" not in source:
    source = source.replace("<application", permission + "\\n\\n    <application", 1)
manifest.write_text(source, encoding="utf-8")
PY
