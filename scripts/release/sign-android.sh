#!/usr/bin/env bash
# Signs the app bundle with the upload key. Usage: sign-android.sh unsigned.aab signed.aab
# Needs ANDROID_UPLOAD_KEYSTORE (base64), ANDROID_UPLOAD_KEYSTORE_PASSWORD and
# ANDROID_UPLOAD_KEY_ALIAS. The key has the same password as the keystore.
set -euo pipefail
summary=${GITHUB_STEP_SUMMARY:-/dev/null}
for name in ANDROID_UPLOAD_KEYSTORE ANDROID_UPLOAD_KEYSTORE_PASSWORD ANDROID_UPLOAD_KEY_ALIAS; do
  if [ -z "${!name:-}" ]; then
    echo "Android: not signed, because the secret $name is missing. See docs/release.md." | tee -a "$summary"
    exit 0
  fi
done
umask 077
keys=$(mktemp -d)
trap 'rm -rf "$keys"' EXIT
base64 -d <<< "$ANDROID_UPLOAD_KEYSTORE" > "$keys/upload.keystore"
jarsigner -keystore "$keys/upload.keystore" -storepass:env ANDROID_UPLOAD_KEYSTORE_PASSWORD \
  -digestalg SHA-256 -signedjar "$2" "$1" "$ANDROID_UPLOAD_KEY_ALIAS" > /dev/null
# jarsigner also succeeds for a file without a signature.
jarsigner -verify "$2" | grep -q '^jar verified' || { echo "::error::The signature is not valid"; exit 1; }
certificate=$(keytool -printcert -jarfile "$2")
if grep -q 'CN=Android Debug' <<< "$certificate"; then
  echo "::error::This is the public test key, not an upload key"
  exit 1
fi
echo "Android: signed. Upload key $(grep -m1 'SHA256:' <<< "$certificate" | xargs)" | tee -a "$summary"
