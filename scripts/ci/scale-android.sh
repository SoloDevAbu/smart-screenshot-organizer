#!/usr/bin/env bash
# Indexes 10,000 screenshots, kills the app midway, and checks that nothing is lost or done twice
# and that memory and disk use stay inside their limits.
source "$(dirname "$0")/common.sh"
source scripts/ci/emulator.sh

TOTAL=10000
STOP_AT=2000
INDEXING_LIMIT_MB=300
BROWSING_LIMIT_MB=200
DATABASE_LIMIT_MB=40
files="/data/data/$APP_ID/files/SQLite"
peak=0

fail() { echo "::error::$1"; exit 1; }

# The database is copied first: the emulator has no reliable sqlite3 of its own.
query() {
  rm -rf build/scale-db && mkdir -p build/scale-db
  adb pull "$files/." build/scale-db > /dev/null 2>&1 || true
  sqlite3 build/scale-db/organizer.db "$1" 2> /dev/null || true
}
# Tries again when the app wrote to the database during the copy.
count_done() {
  local count
  for _ in 1 2 3 4 5; do
    count=$(query 'SELECT COUNT(*) FROM screenshots WHERE status = 1')
    if [ -n "$count" ]; then echo "$count"; return; fi
    sleep 1
  done
}

# Keeps the highest memory use so far in $peak, in MB.
measure() {
  local now
  now=$(adb shell dumpsys meminfo "$APP_ID" | awk '/TOTAL PSS:/ && !found++ { print int($3 / 1024) }') || true
  [ -n "$now" ] || fail 'The app is not running any more'
  if [ "$now" -gt "$peak" ]; then peak=$now; fi
}

start_app() { adb shell am start -W -n "$APP_ID/.MainActivity" > /dev/null; }

# Waits until $1 screenshots are done.
wait_for() {
  local goal=$1 deadline=$((SECONDS + $2)) finished=0
  while [ "${finished:-0}" -lt "$goal" ]; do
    [ $SECONDS -lt $deadline ] || fail "Only ${finished:-0} of $goal screenshots were read in time"
    sleep 5
    measure
    finished=$(count_done)
    echo "${SECONDS}s: ${finished:-?} read, peak memory $peak MB"
  done
}

node scripts/ci/make-library.js build/library "$TOTAL"
adb root > /dev/null
adb wait-for-device
adb install "$1"
adb shell mkdir -p /sdcard/Pictures/Screenshots
adb push build/library/. /sdcard/Pictures/Screenshots/ | tail -1
adb shell content call --uri content://media --method scan_volume --arg external_primary > /dev/null
for permission in READ_MEDIA_IMAGES READ_MEDIA_VISUAL_USER_SELECTED; do
  adb shell pm grant "$APP_ID" "android.permission.$permission"
done
adb logcat -c

start_app
wait_for $STOP_AT 900
adb shell am force-stop "$APP_ID"
before=$(count_done)
echo "Stopped after $before of $TOTAL"
[ "$before" -lt "$TOTAL" ] || fail 'The app finished before it could be stopped'

start_app
# A copy made while the app writes can miss the newest rows, so a low number is checked again.
for _ in 1 2 3 4 5; do
  sleep 5
  after=$(count_done)
  if [ "${after:-0}" -ge "$before" ]; then break; fi
done
[ "${after:-0}" -ge "$before" ] || fail "Results were lost: $before before the stop, $after after it"
wait_for $TOTAL 2400
[ $peak -le $INDEXING_LIMIT_MB ] || fail "Indexing used $peak MB, the limit is $INDEXING_LIMIT_MB MB"
echo "Peak memory while indexing: $peak MB"

adb shell am force-stop "$APP_ID"
peak=0
adb shell am start -W -n "$APP_ID/.MainActivity" | grep TotalTime
sleep 3
for round in 1 2 3 4 5 6 7 8; do
  # A quicker swipe can count as a tap, which opens a screenshot.
  for _ in 1 2 3 4 5; do adb shell input swipe 540 1700 540 300 150; done
  measure
done
adb exec-out screencap -p > "$RESULTS/scale-scrolled.png"
# The newest screenshots are from November 2026, and the oldest from 2023.
adb shell uiautomator dump /sdcard/screen.xml > /dev/null
adb shell cat /sdcard/screen.xml > build/screen.xml
grep -q 'screenshot-tile' build/screen.xml || fail 'Scrolling left the library'
if grep -q 'November 2026' build/screen.xml; then fail 'The library did not scroll'; fi
echo "Peak memory while scrolling: $peak MB"
[ $peak -le $BROWSING_LIMIT_MB ] || fail "Browsing used $peak MB, the limit is $BROWSING_LIMIT_MB MB"

adb shell am force-stop "$APP_ID"
summary=$(query 'SELECT COUNT(*), COUNT(DISTINCT asset_id), SUM(status = 1) FROM screenshots')
[ "$summary" = "$TOTAL|$TOTAL|$TOTAL" ] || fail "The library is not complete: $summary"
size=$(du -m --total build/scale-db | tail -1 | cut -f1)
echo "Database: $size MB"
[ "$size" -le $DATABASE_LIMIT_MB ] || fail "The database is $size MB, the limit is $DATABASE_LIMIT_MB MB"
adb logcat -d > "$RESULTS/logcat.txt"
if grep -E 'FATAL EXCEPTION|SQLITE_CORRUPT' "$RESULTS/logcat.txt"; then exit 1; fi
