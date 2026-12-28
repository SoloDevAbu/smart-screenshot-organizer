#!/usr/bin/env bash
# Fails when the app asks for a permission that is not on the list. Each entry needs a reason.
source "$(dirname "$0")/common.sh"
allowed=(
  android.permission.ACCESS_NETWORK_STATE       # WorkManager: only sees whether a network exists
  android.permission.WAKE_LOCK                  # WorkManager: finish the current image
  android.permission.RECEIVE_BOOT_COMPLETED     # WorkManager: continue indexing after a restart
  android.permission.FOREGROUND_SERVICE         # WorkManager: declared, never started
  android.permission.USE_BIOMETRIC              # Vault: the system's fingerprint, face or PIN prompt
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
