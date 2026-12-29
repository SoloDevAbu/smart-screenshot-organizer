#!/usr/bin/env bash
# Takes the pictures for the App Store in the sizes that Apple asks for. Usage: ios.sh app.app
source "$(dirname "$0")/../ci/common.sh"
app=$PWD/$1
install_maestro
export MAESTRO_DRIVER_STARTUP_TIMEOUT=360000

take() {
  local name=$1 model=$2 size=$3 device
  device=$(xcrun simctl list devices available --json | jq -r --arg model "$model" '
    [.devices | to_entries[] | select(.key | test("iOS")) | {os: .key, d: .value[]}
      | select(.d.name | test($model))] | sort_by(.os) | last | .d.udid')
  [ "$device" != null ] || { echo "::error::No simulator called $model"; return 1; }
  echo "$(date -u +%T) $name: $device"
  xcrun simctl boot "$device"
  xcrun simctl bootstatus "$device" -b > "$RESULTS/boot.txt"
  xcrun simctl status_bar "$device" override --time 9:41 --batteryState charged --batteryLevel 100 \
    --dataNetwork wifi --wifiBars 3 --cellularMode active --cellularBars 4
  xcrun simctl install "$device" "$app"
  xcrun simctl addmedia "$device" scripts/store/demo/*.png
  maestro --device "$device" test --no-ansi --test-output-dir "$RESULTS/$name" \
    --debug-output "$RESULTS/$name" scripts/store/flow.yaml || {
    xcrun simctl io "$device" screenshot "$RESULTS/$name-at-failure.png" || true
    find "$RESULTS/$name" -name maestro.log -exec tail -60 {} + | cut -c1-400
    log_images
    return 1
  }
  node scripts/store/finish.js "$name" "$RESULTS/$name" "$size"
  xcrun simctl shutdown "$device"
}
take iphone-medium '^iPhone 17 Pro$' 1206x2622
take iphone-large '^iPhone 17 Pro Max$' 1320x2868
take ipad '^iPad Pro 13-inch' 2064x2752
