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
step "Running the flows"
run_flows() {
  limit 1080 maestro --device "$device" test --no-ansi --test-output-dir "$RESULTS/maestro" \
    --debug-output "$RESULTS/maestro" "$1" 2>&1 | tee "$RESULTS/flows.txt"
}
# Without its driver Maestro has not run any flow yet.
run_with_driver() {
  run_flows "$1" || { grep -q 'iOS driver not ready in time' "$RESULTS/flows.txt" &&
    step "The test driver did not start. Trying again" && run_flows "$1"; }
}
{ run_with_driver .maestro && run_with_driver .maestro/last/move-to-vault.yaml; } || {
  step "Failed"
  cat "$RESULTS/faces.txt"
  xcrun simctl io "$device" screenshot "$RESULTS/final-screen.png" || true
  log_images
  find "$RESULTS/maestro" -name maestro.log -exec tail -40 {} +
  xcrun simctl spawn "$device" log show --last 5m --predicate \
    'process == "ScreenshotOrganizer" AND subsystem != "com.apple.dt.xctest"' > "$RESULTS/log.txt" || true
  tail -150 "$RESULTS/log.txt" | cut -c1-300
  # Maestro also reports a slow start as a crash. A real one leaves a report.
  cp ~/Library/Logs/DiagnosticReports/ScreenshotOrganizer* "$RESULTS/" 2> /dev/null &&
    head -c 6000 "$RESULTS"/ScreenshotOrganizer* || step "The app did not crash"
  # Shows whether a tap reached the app, whether iOS asked for access to photos, and what the app
  # itself reported.
  step "Taps, photo permission and the app's own errors"
  find "$RESULTS/maestro" -name maestro.log -exec grep -E 'Tap on|Try tapping' {} + | cut -c1-200 || true
  xcrun simctl spawn "$device" log show --last 20m --predicate \
    'process == "tccd" AND eventMessage CONTAINS "AUTHREQ_PROMPTING"' | cut -c1-300 || true
  xcrun simctl spawn "$device" log show --last 20m --predicate \
    'process == "ScreenshotOrganizer" AND subsystem == "com.facebook.react.log"' | cut -c1-300 || true
  exit 1
}
step "Taking pictures with the largest text, in dark mode"
xcrun simctl ui "$device" appearance dark
xcrun simctl ui "$device" content_size accessibility-extra-extra-extra-large
# The flow before this one leaves the vault open, which locks as soon as another screen opens.
for screen in library: search:search collections:collections settings:settings detail:screenshot/2; do
  limit 60 xcrun simctl openurl "$device" "screenshotorganizer://${screen#*:}" || true
  sleep 6
  xcrun simctl io "$device" screenshot "$RESULTS/large-text-${screen%%:*}.png" || true
done
log_images
check_viewer_image
step "Looking for the moved screenshot in the app's files"
node scripts/ci/check-vault-data.mjs \
  "$(xcrun simctl get_app_container "$device" "$APP_ID" data)" "$MOVED_IMAGE"
