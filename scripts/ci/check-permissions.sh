#!/usr/bin/env bash
# Fails when the app asks for a permission that is not on the list, where each entry needs a reason,
# when Android may back the app's data up or copy it to a new phone, or when a library could contact
# Google in the background. modules/screenshot-engine/android/src/main/AndroidManifest.xml says why.
source "$(dirname "$0")/common.sh"
allowed=(
  android.permission.ACCESS_NETWORK_STATE       # WorkManager: only sees whether a network exists
  android.permission.WAKE_LOCK                  # WorkManager: finish the current image
  android.permission.RECEIVE_BOOT_COMPLETED     # Continue indexing and set reminders again after a restart
  android.permission.FOREGROUND_SERVICE         # WorkManager: declared, never started
  android.permission.READ_MEDIA_IMAGES          # Find and show screenshots, Android 13 and later
  android.permission.READ_MEDIA_VISUAL_USER_SELECTED # Share only some photos, Android 14 and later
  android.permission.READ_EXTERNAL_STORAGE      # Find and show screenshots, up to Android 12
  android.permission.WRITE_EXTERNAL_STORAGE     # Delete screenshots, up to Android 10
  android.permission.USE_BIOMETRIC              # Vault: the system's fingerprint, face or PIN prompt
  android.permission.POST_NOTIFICATIONS         # Reminders: Android asks with the first one
  android.permission.SCHEDULE_EXACT_ALARM       # Reminders to the minute, if the person allows it
  "$APP_ID.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION" # AndroidX: private to the app
)
found=$("$(android_tool aapt2)" dump permissions "$1" | sed -n "s/^uses-permission[^:]*: name='\([^']*\)'.*/\1/p" | sort -u)
[ -n "$found" ] || { echo "Could not read the permissions of $1"; exit 1; }
echo "$found"
extra=$(comm -23 <(echo "$found") <(printf '%s\n' "${allowed[@]}" | sort -u))
if [ -n "$extra" ]; then
  echo "::error::Permissions that are not on the list: $(echo $extra)"
  exit 1
fi
manifest=$("$(android_tool aapt2)" dump xmltree --file AndroidManifest.xml "$1")
grep -q 'allowBackup.*=false' <<< "$manifest" && grep -q 'dataExtractionRules' <<< "$manifest" || {
  echo "::error::Android may copy the app's data to the cloud or to another phone"
  exit 1
}
for part in com.google.android.gms.version EmojiCompatInitializer TransportBackendDiscovery; do
  if grep -qF "$part" <<< "$manifest"; then
    echo "::error::$part is in the app, so a library could contact Google"
    exit 1
  fi
done
