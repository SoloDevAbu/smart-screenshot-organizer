# Starts an iPhone simulator. Source it after common.sh. SIMULATOR chooses another model.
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
  jq -r --arg model "${SIMULATOR:-^iPhone}" '[.devices | to_entries[] | select(.key | test("iOS")) | {os: .key, d: .value[] | select(.name | test($model))}] | sort_by(.os) | last | .d.udid')
[ "$device" != null ] || { echo "::error::No simulator called ${SIMULATOR:-iPhone}"; exit 1; }
step "Starting simulator $device"
start_simulator & # Meanwhile, Maestro is downloaded.
install_maestro
wait $!
# GitHub's Macs can need minutes for the first start of the test driver.
export MAESTRO_DRIVER_STARTUP_TIMEOUT=360000
# All flows together take about 10 minutes, but busy Macs have needed more than 18.
run_flows() {
  limit 2100 maestro --device "$device" test --no-ansi --test-output-dir "$RESULTS/maestro" \
    --debug-output "$RESULTS/maestro" "$1" 2>&1 | tee "$RESULTS/flows.txt"
}
# Without its driver Maestro has not run any flow yet, so this is not a second try for a test.
run_with_driver() {
  run_flows "$1" && return
  grep -q 'iOS driver not ready in time' "$RESULTS/flows.txt" || return 1
  step "The test driver did not start. Its last words, then a fresh simulator"
  find "$RESULTS/maestro" -name 'xctest_runner*.log' -exec tail -30 {} + | cut -c1-300 || true
  # Maestro leaves its first driver behind, which would stand in the way of the second.
  pkill xcodebuild || true
  start_simulator || return 1
  # Restarting also stopped the program that shows faces, where a test uses it.
  if declare -F show_faces > /dev/null; then show_faces || return 1; fi
  run_flows "$1"
}
