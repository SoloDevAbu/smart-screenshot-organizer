#!/usr/bin/env bash
# Installs the release app on an iPhone simulator and runs the main user flows.
source "$(dirname "$0")/common.sh"
app=$PWD/$1
install_maestro
device=$(xcrun simctl list devices available --json |
  jq -r '[.devices | to_entries[] | select(.key | test("iOS")) | {os: .key, d: .value[] | select(.name | test("^iPhone"))}] | sort_by(.os) | last | .d.udid')
xcrun simctl boot "$device"
xcrun simctl bootstatus "$device" -b > /dev/null
xcrun simctl install "$device" "$app"
maestro --device "$device" test --no-ansi --test-output-dir "$RESULTS/maestro" \
  --debug-output "$RESULTS/maestro" .maestro || {
  log_images
  xcrun simctl spawn "$device" log show --last 5m --predicate 'process == "ScreenshotOrganizer"' > "$RESULTS/log.txt" || true
  tail -60 "$RESULTS/log.txt"
  cp ~/Library/Logs/DiagnosticReports/ScreenshotOrganizer* "$RESULTS/" 2> /dev/null || true
  exit 1
}
log_images
