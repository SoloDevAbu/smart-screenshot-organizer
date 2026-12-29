#!/usr/bin/env bash
# Installs the release app on an iPhone simulator and runs the main user flows.
source "$(dirname "$0")/common.sh"
app=$PWD/$1

step() { echo "$(date -u +%T) $*"; }
# macOS has no `timeout` command.
limit() { perl -e 'alarm shift; exec @ARGV or die' "$@"; }
# Only for preparing the simulator, which can hang on a busy Mac. Tests get no second try.
twice() { "$@" || { step "Trying again: $*"; start_simulator; "$@"; }; }
# Usually takes 2 minutes, but busy Macs have needed 9.
start_simulator() {
  limit 120 xcrun simctl shutdown "$device" 2> /dev/null || true
  xcrun simctl boot "$device"
  # It prints its progress several times a second.
  limit 720 xcrun simctl bootstatus "$device" -b > "$RESULTS/boot.txt"
}

device=$(xcrun simctl list devices available --json |
  jq -r '[.devices | to_entries[] | select(.key | test("iOS")) | {os: .key, d: .value[] | select(.name | test("^iPhone"))}] | sort_by(.os) | last | .d.udid')
step "Starting simulator $device"
start_simulator & # Meanwhile, Maestro is downloaded.
install_maestro
wait $!
step "Installing the app"
twice limit 240 xcrun simctl install "$device" "$app"
# iOS recognizes screenshots by a comment inside the file, which these images have.
date_test_images
twice limit 240 xcrun simctl addmedia "$device" .maestro/media/*.png
# GitHub's Macs can need minutes for the first start of the test driver.
export MAESTRO_DRIVER_STARTUP_TIMEOUT=360000
# The vault needs Face ID: switch it on, and show the simulator a matching face every second.
xcrun simctl spawn "$device" notifyutil -s com.apple.BiometricKit.enrollmentChanged 1
xcrun simctl spawn "$device" notifyutil -p com.apple.BiometricKit.enrollmentChanged
# A small program does it from inside. Starting `notifyutil` each time took up to 19 seconds on a
# busy Mac, and Face ID can give up before that.
xcrun --sdk iphonesimulator clang -target "$(uname -m)-apple-ios17.0-simulator" \
  -o build/show-face scripts/ci/show-face.c
xcrun simctl spawn "$device" "$PWD/build/show-face" > "$RESULTS/faces.txt" 2>&1 &
face_pid=$!
trap 'kill $face_pid 2> /dev/null || true' EXIT
step "Experiment, quiet"
limit 900 maestro --device "$device" test --no-ansi --debug-output "$RESULTS/m1" .maestro/experiment.yaml 2>&1 | tail -5 || true
step "Experiment, busy Mac"
for _ in 1 2 3; do yes > /dev/null & busy="${busy:-} $!"; done
limit 1100 maestro --device "$device" test --no-ansi --debug-output "$RESULTS/m2" .maestro/experiment.yaml 2>&1 | tail -5 || true
kill $busy
step "What the app received"
xcrun simctl spawn "$device" log show --last 60m --style compact --predicate \
  'process == "ScreenshotOrganizer" AND eventMessage CONTAINS "TYPED"' | cut -c1-260
