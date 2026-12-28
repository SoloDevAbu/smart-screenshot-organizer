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
if grep -E 'FATAL EXCEPTION|SQLITE_CORRUPT' "$RESULTS/logcat.txt"; then exit 1; fi
