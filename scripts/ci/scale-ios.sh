#!/usr/bin/env bash
# Opens a large photo library on an iPhone simulator, stops the app while it reads, and checks that
# nothing is read twice and that memory and disk use stay inside their limits. A simulator reads text
# without the iPhone's own chip for it, so only a part of the library is really read.
source "$(dirname "$0")/common.sh"
source scripts/ci/simulator.sh

TOTAL=10000
STOP_AT=60
LEFT=100
INDEXING_LIMIT_MB=300
BROWSING_LIMIT_MB=200
DATABASE_LIMIT_MB=40
BATCH=20 # As in src/features/indexing/catch-up.ts.
peak=0

fail() {
  echo "::error::$1"
  xcrun simctl io "$device" screenshot "$RESULTS/scale-failed.png" || true
  log_images
  exit 1
}
query() { /usr/bin/sqlite3 -cmd '.timeout 5000' "$database" "$1"; }
count_done() { query 'SELECT COUNT(*) FROM screenshots WHERE status = 1' || echo 0; }
app_pid() { pgrep -x ScreenshotOrganizer | tail -1; }

# Keeps the highest memory use so far in $peak, in MB. It is the number iOS itself goes by.
measure() {
  local pid now
  pid=$(app_pid) || fail 'The app is not running any more'
  now=$(sudo footprint -p "$pid" | awk '/Footprint:/ && !found++ {
    for (i = 1; i < NF; i++) if ($i == "Footprint:") print int($(i + 1) / ($(i + 2) == "KB" ? 1024 : $(i + 2) == "GB" ? 1 / 1024 : 1)) }')
  [ -n "$now" ] || fail 'Could not measure the memory'
  if [ "$now" -gt "$peak" ]; then peak=$now; fi
}
wait_for() {
  local goal=$1 deadline=$((SECONDS + $2)) finished=0
  while [ "$finished" -lt "$goal" ]; do
    [ $SECONDS -lt $deadline ] || fail "Only $finished of $goal screenshots were read in time"
    sleep 5
    measure
    finished=$(count_done)
    echo "${SECONDS}s: $finished read, peak memory $peak MB"
  done
}
stop_app() { xcrun simctl terminate "$device" "$APP_ID"; }

step "Adding $TOTAL screenshots to Photos"
node scripts/ci/make-library.js build/library "$TOTAL"
find build/library -name '*.png' | sort | xargs -n 500 xcrun simctl addmedia "$device"
step 'Opening the app'
xcrun simctl install "$device" "$1"
maestro --device "$device" test --no-ansi .maestro/scale/start.yaml
folder=$(xcrun simctl get_app_container "$device" "$APP_ID" data)
database="$folder/Library/Application Support/database/organizer.db"
found=$(query 'SELECT COUNT(*) FROM screenshots WHERE is_available = 1')
step "Found $found screenshots"
[ "$found" = $TOTAL ] || fail "The app found $found of $TOTAL screenshots"

wait_for $STOP_AT 900
stop_app
before=$(count_done)
step "Stopped after $before"
# Marks the finished ones. Reading an image again replaces its hash, and so the mark. Of the others,
# only some stay to be read. The rest gets the text of a real screenshot.
query "
  UPDATE screenshots SET phash = 'kept' WHERE status = 1;
  UPDATE screenshots SET status = 1, phash = 'skipped', text = 'Payment successful ' ||
    COALESCE((SELECT text FROM screenshots WHERE text <> '' LIMIT 1), '') || ' ' || id
    WHERE status = 0 AND id NOT IN (SELECT id FROM screenshots WHERE status = 0 ORDER BY id LIMIT $LEFT);"
# The app then makes a new queue from the database.
rm -f "$folder/Library/Application Support/screenshot-engine/pending"*
xcrun simctl launch "$device" "$APP_ID" > /dev/null
wait_for $TOTAL 1200
echo "Peak memory while indexing: $peak MB"
[ $peak -le $INDEXING_LIMIT_MB ] || fail "Indexing used $peak MB, the limit is $INDEXING_LIMIT_MB MB"
kept=$(query "SELECT COUNT(*) FROM screenshots WHERE phash = 'kept'")
echo "Read only once: $kept of the $before from before the stop"
# The app may save the last batch before the stop a second time.
[ "$kept" -ge $((before - BATCH)) ] || fail "$((before - kept)) finished screenshots were read again"

step 'Scrolling'
stop_app
peak=0
maestro --device "$device" test --no-ansi .maestro/scale/scroll.yaml &
flow=$!
while kill -0 $flow 2> /dev/null; do
  if app_pid > /dev/null; then measure; fi
  sleep 2
done
wait $flow || fail 'Scrolling the library failed'
echo "Peak memory while scrolling: $peak MB"
[ $peak -le $BROWSING_LIMIT_MB ] || fail "Browsing used $peak MB, the limit is $BROWSING_LIMIT_MB MB"
stop_app
size=$(du -sm "$(dirname "$database")" | cut -f1)
echo "Database: $size MB"
[ "$size" -le $DATABASE_LIMIT_MB ] || fail "The database is $size MB, the limit is $DATABASE_LIMIT_MB MB"
find . ~/.maestro/tests -name 'scale-*.png' -not -path './node_modules/*' -exec cp -n {} "$RESULTS/" \; 2> /dev/null || true
log_images
