#!/usr/bin/env bash
# Temporary: what does the app ask Google Play services for while it reads images?
source "$(dirname "$0")/common.sh"
export IMAGE_KIND=google_apis
source scripts/ci/emulator.sh
adb root; adb wait-for-device; sleep 20
adb shell dumpsys package com.google.android.gms | grep -m1 versionName
adb install "$1"
for t in GmsClient GoogleApiManager GooglePlayServicesUtil ConnectionTracker DynamiteModule FontsContract; do adb shell setprop log.tag.$t VERBOSE; done
adb shell mkdir -p /sdcard/Pictures/Screenshots
adb push .maestro/media/. /sdcard/Pictures/Screenshots/
adb shell content call --uri content://media --method scan_volume --arg external_primary > /dev/null
for p in READ_MEDIA_IMAGES READ_MEDIA_VISUAL_USER_SELECTED; do adb shell pm grant "$APP_ID" android.permission.$p; done
set +e +o pipefail
adb logcat -G 16M; adb logcat -c
adb shell am start -W -n "$APP_ID/.MainActivity"
( for i in $(seq 90); do adb shell "dumpsys activity services com.google.android.gms | grep -E 'ServiceRecord|ConnectionRecord.*' ; dumpsys activity providers com.google.android.gms | grep -E '$APP_ID'" ; sleep 1; done ) > "$RESULTS/polls.txt" 2>&1 &
poller=$!
maestro test --no-ansi .maestro/scale/start.yaml || true
wait $poller
pid=$(adb shell pidof "$APP_ID"); echo "app pid $pid"
adb logcat -d > "$RESULTS/logcat.txt"
adb exec-out screencap -p > "$RESULTS/probe-screen.png"
echo "=== connections seen from the app"
grep -E "$APP_ID|telemetry" "$RESULTS/polls.txt" | sort | uniq -c | cut -c1-300 | head -40
echo "=== log lines of the app about Google"
grep -E " $pid " "$RESULTS/logcat.txt" | grep -iE 'gms|google|Dynamite|emoji|font|mlkit|IndexWorker|transport' | cut -c1-300 | head -80
echo "=== other processes about the app"
grep -F "$APP_ID" "$RESULTS/logcat.txt" | grep -v " $pid " | grep -iE 'gms|font|telemetry|bind|provider' | cut -c1-300 | head -60
echo "=== done"
adb shell dumpsys activity services com.google.android.gms | grep -iE 'telemetry' -A14 | head -60
