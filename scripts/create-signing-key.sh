#!/usr/bin/env bash
# Creates the release signing key for Tended and prints the values to store as GitHub secrets.
# Run once, on your own computer. Keep the .jks file and passwords somewhere safe: every future
# update must be signed with this same key, or Android refuses to install it over the old app.
set -euo pipefail

OUT="${1:-tended-release.jks}"
ALIAS="tended"
if [[ -e "$OUT" ]]; then
  echo "$OUT already exists; not overwriting." >&2
  exit 1
fi
read -r -s -p "Choose a keystore password (6+ characters): " PASS
echo
keytool -genkeypair -v -keystore "$OUT" -alias "$ALIAS" -keyalg RSA -keysize 4096 -validity 10000 \
  -storepass "$PASS" -keypass "$PASS" -dname "CN=Tended, O=Tended, C=IN"

cat <<EOF

Add these repository secrets (Settings → Secrets and variables → Actions):
  ANDROID_KEYSTORE_BASE64   = output of: base64 -w0 "$OUT"   (macOS: base64 -i "$OUT")
  ANDROID_KEYSTORE_PASSWORD = the password you just chose
  ANDROID_KEY_ALIAS         = $ALIAS
  ANDROID_KEY_PASSWORD      = the password you just chose
EOF
