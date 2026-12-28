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
# Each flow restarts the app, so what it was busy with is recorded along the way.
watch_app() {
  local minute pid
  for minute in {10..60}; do
    sleep 60
    pid=$(pgrep -x ScreenshotOrganizer | head -1) || continue
    echo "$(date -u +%T) $(uptime | sed 's/.*load/load/') app: $(ps -o %cpu=,time=,rss= -p "$pid")"
    sample "$pid" 2 -mayDie > "$RESULTS/sample-$minute.txt" 2> /dev/null || true
  done
}
watch_app > "$RESULTS/activity.txt" 2>&1 &
trap 'kill %1 2> /dev/null || true' EXIT
step "Running the flows"
limit 1800 maestro --device "$device" test --no-ansi --test-output-dir "$RESULTS/maestro" \
  --debug-output "$RESULTS/maestro" .maestro || {
  step "Failed"
  xcrun simctl io "$device" screenshot "$RESULTS/final-screen.png" || true
  log_images
  cat "$RESULTS/activity.txt"
  # What the app was doing when it last read text.
  reading=$(grep -l VNImageRequestHandler "$RESULTS"/sample-*.txt | tail -1) || true
  if [ -n "$reading" ]; then head -150 "$reading"; fi
  find "$RESULTS/maestro" -name maestro.log -exec tail -40 {} +
  xcrun simctl spawn "$device" log show --last 20m --predicate \
    'process == "ScreenshotOrganizer" AND subsystem != "com.apple.dt.xctest"' > "$RESULTS/log.txt" || true
  tail -60 "$RESULTS/log.txt"
  cp ~/Library/Logs/DiagnosticReports/ScreenshotOrganizer* "$RESULTS/" 2> /dev/null || true
  exit 1
}
log_images
