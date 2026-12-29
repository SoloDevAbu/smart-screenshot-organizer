# Starts an iPhone simulator. Source it after common.sh.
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
# GitHub's Macs can need minutes for the first start of the test driver.
export MAESTRO_DRIVER_STARTUP_TIMEOUT=360000
