#!/usr/bin/env bash
# Takes the pictures for Google Play, on a phone and on a tablet. Usage: android.sh app.apk
source "$(dirname "$0")/../ci/common.sh"
source scripts/ci/emulator.sh

adb install "$1"
adb shell mkdir -p /sdcard/Pictures/Screenshots
date_test_images scripts/store/demo
adb push scripts/store/demo/. /sdcard/Pictures/Screenshots/
adb shell content call --uri content://media --method scan_volume --arg external_primary > /dev/null

# A tidy status bar: full battery, no warnings.
demo() { adb shell am broadcast -a com.android.systemui.demo -e command "$@" > /dev/null; }
tidy_status_bar() {
  adb shell settings put global sysui_demo_allowed 1
  demo enter
  demo clock -e hhmm 0941
  demo battery -e level 100 -e plugged false
  demo network -e airplane hide -e wifi show -e level 4 -e fully true
  demo notifications -e visible false
}

take() {
  tidy_status_bar
  maestro test --no-ansi --test-output-dir "$RESULTS/$1" --debug-output "$RESULTS/$1" scripts/store/flow.yaml
  node scripts/store/finish.js "$1" "$RESULTS/$1" "$2"
  find "$RESULTS/$1" -name '*.png' -delete # Or they would be printed a second time.
}
# Google's help pages name two limits for the longer side: 2 and 2.3 times the shorter one. This fits both.
adb shell wm size 1080x2160
sleep 5
take android-phone 1080x2160
# A 10-inch tablet. Google Play wants at least 1080 pixels on the short side.
adb shell wm size 1600x2560
adb shell wm density 320
sleep 5
take android-tablet 1600x2560
