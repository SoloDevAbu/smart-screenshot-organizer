#!/usr/bin/env bash
# Installs the release app on an emulator in airplane mode and runs the main user flows.
source "$(dirname "$0")/common.sh"
source scripts/ci/emulator.sh

# The vault only works on a phone with a screen lock. .maestro/vault.yaml types this PIN.
adb shell locksettings set-pin 1379
adb install "$1"
adb shell mkdir -p /sdcard/Pictures/Screenshots
date_test_images
adb push .maestro/media/. /sdcard/Pictures/Screenshots/
adb shell content call --uri content://media --method scan_volume --arg external_primary > /dev/null
adb logcat -c

maestro test --no-ansi --test-output-dir "$RESULTS/maestro" --debug-output "$RESULTS/maestro" .maestro
check_viewer_image

# The background worker must have run offline once, and must be scheduled again without waiting for
# a network.
adb logcat -d > "$RESULTS/logcat.txt"
if ! grep -q 'Worker result SUCCESS.*IndexWorker' "$RESULTS/logcat.txt"; then
  echo "::error::Background indexing did not run"; exit 1
fi
adb shell dumpsys jobscheduler "$APP_ID" > "$RESULTS/jobs.txt"
constraints=$(sed '/^ *Active jobs:/,$d' "$RESULTS/jobs.txt" |
  grep -A12 "Service: $APP_ID/androidx.work" | grep -m1 'Required constraints:' || true)
echo "Background indexing: $constraints"
if [ -z "$constraints" ]; then echo "::error::Background indexing is not scheduled"; exit 1; fi
if [[ $constraints == *CONNECTIVITY* ]]; then
  echo "::error::Background indexing waits for a network"; exit 1
fi

adb shell am start -W -S -n "$APP_ID/.MainActivity" | tee "$RESULTS/startup.txt"
sleep 5
adb shell dumpsys meminfo "$APP_ID" | tee "$RESULTS/memory.txt" | grep -E 'TOTAL PSS|Native Heap|Java Heap' || true
adb logcat -d > "$RESULTS/logcat.txt"
# The flows also open other apps. Their crashes are shown, but only this app's count.
grep -A25 'FATAL EXCEPTION' "$RESULTS/logcat.txt" | cut -c1-300 || true
if grep -E "AndroidRuntime: Process: $APP_ID|SQLITE_CORRUPT" "$RESULTS/logcat.txt"; then
  echo "::error::The app crashed"; exit 1
fi

scripts/ci/accessibility-android.sh

# The flows after this one delete photos, so they run last.
# Move a screenshot into the vault, and look for it in everything the app has stored.
run_last_flow() {
  local flow=$1
  shift
  maestro test --no-ansi --test-output-dir "$RESULTS/$flow" --debug-output "$RESULTS/$flow" "$@" \
    ".maestro/last/$flow.yaml"
}
run_last_flow cleanup
run_last_flow move-to-vault
code=$(grep -rhoE 'Recovery code [0-9A-Z-]{34}' "$RESULTS/move-to-vault" | tail -1 | cut -d ' ' -f 3)
[ -n "$code" ] || { echo "::error::The recovery code is not in the log"; exit 1; }
adb root > /dev/null
timeout 60 adb wait-for-device
mkdir -p build/app-data
adb exec-out tar -c -C /data/data "$APP_ID" 2> /dev/null | tar -x -C build/app-data
node scripts/ci/check-vault-data.mjs build/app-data "$MOVED_IMAGE"

# Removing the screen lock destroys the key on the phone. The recovery code must open the vault.
adb shell locksettings clear --old 1379
adb shell locksettings set-pin 1379
run_last_flow recover-vault -e "CODE=$code"

# A reminder must survive a restart and a change of time zone. The flow leaves one for next week.
adb shell locksettings clear --old 1379
# So that Android delivers to the minute, which also keeps this test short.
adb shell appops set "$APP_ID" SCHEDULE_EXACT_ALARM allow
run_last_flow reminders
fire_at=$(adb shell cat "/data/data/$APP_ID/files/reminders.json" |
  jq '[.[] | select(.isShown | not)][0].fireAt / 1000 | floor')
# Starting as new may have reset this permission. Android saves it only now and then, and the restart
# below would lose it.
adb shell appops set "$APP_ID" SCHEDULE_EXACT_ALARM allow
adb shell appops write-settings
adb shell cmd alarm set-timezone Pacific/Auckland
# Restarts everything above the kernel. Android forgets all alarms, as in a normal restart.
adb shell 'setprop sys.boot_completed 0; stop; sleep 2; start'
timeout 180 adb shell 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 1; done'
is_shown() { adb shell dumpsys notification --noredact | grep 'Renew the passport' > /dev/null; }
has_alarm() { adb shell dumpsys alarm | grep 'walarm\*:exact' > /dev/null; }
# Usage: wait_until <command> <what is wrong if it never succeeds>
wait_until() {
  local i
  for i in $(seq 30); do "$1" && return; sleep 2; done
  echo "::error::$2"
  adb shell dumpsys alarm | grep -A6 "$APP_ID" | head -60
  return 1
}
wait_until has_alarm "No alarm is set after a restart"
adb shell date "@$((fire_at - 20))" > /dev/null
sleep 5
if is_shown; then echo "::error::The reminder came too early"; exit 1; fi
wait_until is_shown "The reminder did not come"
echo "The reminder was due at $fire_at. It is now $(adb shell date '+%s, %F %T %Z')"
