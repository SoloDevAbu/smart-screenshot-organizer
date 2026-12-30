#!/usr/bin/env bash
# Indexes 10,000 screenshots, kills the app midway, and checks that nothing is lost or done twice
# and that memory and disk use stay inside their limits.
source "$(dirname "$0")/common.sh"
source scripts/ci/emulator.sh
source scripts/ci/app-database.sh

TOTAL=10000
STOP_AT=2000
INDEXING_LIMIT_MB=300
BROWSING_LIMIT_MB=200
DATABASE_LIMIT_MB=40
BATCH=20 # As in src/features/indexing/catch-up.ts.
peak=0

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
become_root
adb install "$1"
adb shell mkdir -p /sdcard/Pictures/Screenshots
adb push build/library/. /sdcard/Pictures/Screenshots/ | tail -1
adb shell content call --uri content://media --method scan_volume --arg external_primary > /dev/null
for permission in READ_MEDIA_IMAGES READ_MEDIA_VISUAL_USER_SELECTED; do
  adb shell pm grant "$APP_ID" "android.permission.$permission"
done
# Written from the start, because Android keeps only the newest lines.
adb logcat -c
adb logcat > "$RESULTS/scale-logcat.txt" &

start_app
wait_for $STOP_AT 900

# Away from the screen, Android's own worker goes on, and does not wait for a network. The app only
# finishes the batch it has begun.
adb shell input keyevent HOME
sleep 5
constraints=$(background_constraints)
echo "Reading in the background: $constraints"
[ -n "$constraints" ] || fail 'Reading does not go on in the background'
[[ $constraints != *CONNECTIVITY* ]] || fail 'Reading in the background waits for a network'
count_waiting() { adb shell "cat /data/data/$APP_ID/files/screenshot-engine/results 2> /dev/null | wc -l"; }
for _ in $(seq 30); do
  [ "$(count_waiting)" -lt $((5 * BATCH)) ] || break
  sleep 2
done
[ "$(count_waiting)" -ge $((5 * BATCH)) ] || fail "Only $(count_waiting) were read in the background"
start_app
wait_for $((STOP_AT + 200)) 120
adb shell am force-stop "$APP_ID"
before=$(count_done)
echo "Stopped after $before of $TOTAL"
[ "$before" -lt "$TOTAL" ] || fail 'The app finished before it could be stopped'
# Marks the finished ones. Reading an image again replaces its hash, and so the mark.
query "UPDATE screenshots SET phash = 'kept' WHERE status = 1"
put_database

start_app
wait_for $TOTAL 2400
[ $peak -le $INDEXING_LIMIT_MB ] || fail "Indexing used $peak MB, the limit is $INDEXING_LIMIT_MB MB"
echo "Peak memory while indexing: $peak MB"
sleep 5
constraints=$(background_constraints)
[ -z "$constraints" ] || fail "Background work is still scheduled: $constraints"

adb shell am force-stop "$APP_ID"
peak=0
adb shell am start -W -n "$APP_ID/.MainActivity" | grep TotalTime
sleep 3
for round in 1 2 3 4 5 6 7 8; do
  # A quicker swipe can count as a tap, which opens a screenshot.
  # The pause lets the list roll on, as it does under a finger.
  for _ in 1 2 3 4 5; do
    adb shell input swipe 540 1700 540 300 150
    sleep 1
  done
  measure
done
adb exec-out screencap -p > "$RESULTS/scale-scrolled.png"
# There are 8 screenshots for every day before December 2026, and the app loads 120 at a time.
adb shell uiautomator dump /sdcard/screen.xml > /dev/null
adb shell cat /sdcard/screen.xml > build/screen.xml
reached=$(grep -oE 'Screenshot, [A-Z][a-z]+ [0-9]+, 20[0-9]{2}' build/screen.xml | tail -1 | cut -d' ' -f2-) || true
[ -n "$reached" ] || fail 'Scrolling left the library'
echo "Scrolled to $reached"
[ "$(date -d "$reached" +%s)" -lt "$(date -d 2026-11-01 +%s)" ] || fail 'The library stopped loading more'
echo "Peak memory while scrolling: $peak MB"
[ $peak -le $BROWSING_LIMIT_MB ] || fail "Browsing used $peak MB, the limit is $BROWSING_LIMIT_MB MB"

adb shell am force-stop "$APP_ID"
size=$(adb shell du -sm "$files" | cut -f1)
echo "Database on the phone: $size MB"
[ "$size" -le $DATABASE_LIMIT_MB ] || fail "The database is $size MB, the limit is $DATABASE_LIMIT_MB MB"
finished=$(count_done)
[ "$finished" = "$TOTAL" ] || fail "The library is not complete: $finished of $TOTAL"
kept=$(query "SELECT COUNT(*) FROM screenshots WHERE phash = 'kept'")
echo "Read only once: $kept of the $before from before the stop"
# The app may save the last batch before the stop a second time.
[ "$kept" -ge $((before - BATCH)) ] || fail "$((before - kept)) finished screenshots were read again"

# Most test images have no text. This gives all of them the text of real screenshots.
/usr/bin/sqlite3 build/app-db/organizer.db "
  CREATE TEMP TABLE sample AS SELECT group_concat(text, ' ') AS text FROM
    (SELECT DISTINCT text FROM screenshots WHERE text <> '' LIMIT 3);
  CREATE TEMP TABLE found AS SELECT DISTINCT kind, value, label FROM entities LIMIT 4;
  INSERT INTO entities (screenshot_id, kind, value, label)
    SELECT s.id, f.kind, f.value || s.id, f.label FROM screenshots s, found f WHERE s.text = '';
  UPDATE screenshots SET text = (SELECT text FROM sample) || ' ' || id WHERE text = '';"
size=$(du -sm build/app-db | cut -f1)
echo "Database with text in every screenshot: $size MB"
[ "$size" -le $DATABASE_LIMIT_MB ] || fail "With text, the database is $size MB, the limit is $DATABASE_LIMIT_MB MB"

# People also delete screenshots in other apps, many at once.
DELETED=2000
put_database
adb shell "cd /sdcard/Pictures/Screenshots && ls | head -$DELETED | xargs rm"
adb shell content call --uri content://media --method scan_volume --arg external_primary > /dev/null
start_app
left= started=$SECONDS
for _ in $(seq 60); do
  left=$(query 'SELECT COUNT(*) FROM screenshots')
  [ "$left" != $((TOTAL - DELETED)) ] || break
  sleep 1
done
[ "$left" = $((TOTAL - DELETED)) ] || fail "After deleting $DELETED photos, $left screenshots are left"
echo "Noticed $DELETED deleted photos $((SECONDS - started)) seconds after the start"
if grep -E 'FATAL EXCEPTION|SQLITE_CORRUPT' "$RESULTS/scale-logcat.txt"; then exit 1; fi
