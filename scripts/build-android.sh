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

echo "Prepared Tended Android package from web frontend at $(git -C "$WEB_REPO_DIR" rev-parse --short HEAD)"
