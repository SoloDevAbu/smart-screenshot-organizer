#!/usr/bin/env bash
# Takes the pictures for the App Store in the sizes that Apple asks for. Usage: ios.sh app.app [all|iphone|ipad]
source "$(dirname "$0")/../ci/common.sh"
app=$PWD/$1
devices=${2:-all}
date_test_images scripts/store/demo

# In a shell of its own, because simulator.sh prepares one device and keeps its results apart.
take() (
  name=$1
  size=$3
  SIMULATOR=$2
  RESULTS=$RESULTS/$name
  mkdir -p "$RESULTS"
  source scripts/ci/simulator.sh
  tidy_status_bar() {
    xcrun simctl status_bar "$device" override --time 9:41 --batteryState charged \
      --batteryLevel 100 --dataNetwork wifi --wifiBars 3 --cellularMode active --cellularBars 4
  }
  # run_with_driver calls this after it had to restart the simulator, which clears the status bar.
  show_faces() { tidy_status_bar; }
  twice limit 240 xcrun simctl install "$device" "$app"
  twice limit 240 xcrun simctl addmedia "$device" scripts/store/demo/*.png
  tidy_status_bar
  # These are pictures, not tests, so a second try is fine: once the test driver died on the iPad.
  run_with_driver scripts/store/flow.yaml || {
    step "What the test tool did last, and its driver's last words"
    find "$RESULTS/maestro" -name maestro.log -exec grep -vE 'viewHierarchy|deviceInfo|metadata' {} + |
      tail -60 | cut -c1-300 || true
    find "$RESULTS/maestro" -name 'xctest_runner*.log' -exec tail -60 {} + | cut -c1-300 || true
    xcrun simctl io "$device" screenshot "$RESULTS/at-failure.png" || true
    log_images || true
    rm -rf "$RESULTS/maestro" "$RESULTS/at-failure.png"
    pkill xcodebuild || true
    start_simulator
    tidy_status_bar
    run_with_driver scripts/store/flow.yaml
  }
  node scripts/store/finish.js "$name" "$RESULTS/maestro" "$size"
  xcrun simctl shutdown "$device"
)
if [ "$devices" != ipad ]; then
  take iphone-medium '^iPhone 17 Pro$' 1206x2622
  take iphone-large '^iPhone 17 Pro Max$' 1320x2868
fi
if [ "$devices" != iphone ]; then take ipad '^iPad Pro 13-inch' 2064x2752; fi
