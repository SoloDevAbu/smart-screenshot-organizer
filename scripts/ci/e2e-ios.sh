#!/usr/bin/env bash
# Installs the release app on an iPhone simulator and runs the main user flows.
source "$(dirname "$0")/common.sh"
app=$PWD/$1

step() { echo "$(date -u +%T) $*"; }
# macOS has no `timeout` command.
limit() { perl -e 'alarm shift; exec @ARGV or die' "$@"; }

device=$(xcrun simctl list devices available --json |
  jq -r '[.devices | to_entries[] | select(.key | test("iOS")) | {os: .key, d: .value[] | select(.name | test("^iPhone"))}] | sort_by(.os) | last | .d.udid')
step "Starting simulator $device"
xcrun simctl boot "$device"
install_maestro
# It prints its progress several times a second.
limit 420 xcrun simctl bootstatus "$device" -b > "$RESULTS/boot.txt"
step "Installing the app"
limit 120 xcrun simctl install "$device" "$app"
# GitHub's Macs can need minutes for the first start of the test driver.
export MAESTRO_DRIVER_STARTUP_TIMEOUT=360000
step "Running the flows"
limit 720 maestro --device "$device" test --no-ansi --test-output-dir "$RESULTS/maestro" \
  --debug-output "$RESULTS/maestro" .maestro || {
  step "Failed"
  xcrun simctl io "$device" screenshot "$RESULTS/final-screen.png" || true
  log_images
  find "$RESULTS/maestro" -name maestro.log -exec tail -40 {} +
  xcrun simctl spawn "$device" log show --last 5m --predicate \
    'process == "ScreenshotOrganizer" AND subsystem != "com.apple.dt.xctest"' > "$RESULTS/log.txt" || true
  tail -150 "$RESULTS/log.txt" | cut -c1-300
  cp ~/Library/Logs/DiagnosticReports/ScreenshotOrganizer* "$RESULTS/" 2> /dev/null || true
  exit 1
}
log_images
