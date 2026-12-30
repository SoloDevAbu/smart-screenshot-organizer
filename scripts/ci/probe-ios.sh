#!/usr/bin/env bash
# Temporary: does a tap in the list of notifications open the app, and does the app use the network?
source "$(dirname "$0")/common.sh"
app=$PWD/$1
source scripts/ci/simulator.sh
twice limit 240 xcrun simctl install "$device" "$app"
date_test_images
twice limit 240 xcrun simctl addmedia "$device" .maestro/media/*.png
settle
( while :; do for p in $(pgrep -x ScreenshotOrganizer); do lsof -nP -a -i -p "$p" 2>/dev/null; done; sleep 2; done ) > "$RESULTS/lsof.txt" &
sampler=$!
run_with_driver .maestro/last/probe-list.yaml || true
echo "=== processes of the app now"; pgrep -xl ScreenshotOrganizer || echo none
echo "=== SpringBoard about the tap"
xcrun simctl spawn "$device" log show --last 5m --style compact --predicate 'process == "SpringBoard" AND eventMessage CONTAINS "com.solodevabu.screenshotorganizer"' | cut -c1-260 | tail -70 || true
echo "=== control: another program that does use the network"
xcrun simctl openurl "$device" https://example.com || true
sleep 25
kill $sampler
echo "=== open connections of the app, by lsof"; sort "$RESULTS/lsof.txt" | uniq -c | head
xcrun simctl spawn "$device" log show --last 25m --style compact --predicate 'subsystem IN {"com.apple.network", "com.apple.CFNetwork"}' > "$RESULTS/network.txt" || true
echo "=== network log lines per program"
awk '{print $4}' "$RESULTS/network.txt" | sed 's/\[.*//' | sort | uniq -c | sort -rn | head -30
echo "=== those of the app"
grep 'ScreenshotOrganizer\[' "$RESULTS/network.txt" | cut -c1-300 | head -40 || true
log_images
