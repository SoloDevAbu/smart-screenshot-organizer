#!/usr/bin/env bash
# Fills an older version of the app, updates it to this one, and checks that nothing is lost: not by
# the update, not when the app is killed during it, and not when it is killed during a move into the
# vault. Usage: update-android.sh <this app> <folder with the older version's code and app>
source "$(dirname "$0")/common.sh"
new_app=$1
old=$2
# An update needs the same signature. The older app has that of its own build.
sign_app "$old/build/app.apk" build/old-app.apk
sign_app "$new_app" build/new-app.apk
source scripts/ci/emulator.sh
source scripts/ci/app-database.sh

run_flow() {
  local file=$1 name
  shift
  name=$(basename "$file" .yaml)
  maestro test --no-ansi --test-output-dir "$RESULTS/$name" --debug-output "$RESULTS/$name" "$@" "$file"
}
photos() { adb shell ls /sdcard/Pictures/Screenshots | grep -c '^Screenshot_'; }
# One of the test images goes into the vault, the others stay in the library.
left=$(($(find .maestro/media -name 'Screenshot_*' | wc -l) - 1))
vault_items() { adb shell "ls /data/data/$APP_ID/files/vault/items" | grep -cE '^[0-9a-f]{32}' || true; }

# Everything a person put into the app, and what it read from the images. A hash that is still the
# same shows that the image was not read again.
content() {
  query "
    SELECT 'screenshot', id, asset_id, taken_at, text, phash, category, category_is_manual, is_favorite
      FROM screenshots ORDER BY id;
    SELECT 'tag', t.name, s.screenshot_id FROM tags t JOIN screenshot_tags s ON s.tag_id = t.id ORDER BY 2, 3;
    SELECT 'collection', c.name, c.is_pinned, i.screenshot_id
      FROM collections c JOIN collection_items i ON i.collection_id = c.id ORDER BY 2, 4;
    SELECT 'reminder', screenshot_id, fire_at, note, is_done FROM reminders ORDER BY 2, 3;"
}

become_root
adb shell locksettings set-pin 1379
adb shell mkdir -p /sdcard/Pictures/Screenshots
date_test_images
adb push .maestro/media/. /sdcard/Pictures/Screenshots/ | tail -1
adb shell content call --uri content://media --method scan_volume --arg external_primary > /dev/null
adb logcat -c
adb logcat > "$RESULTS/logcat.txt" &

echo "== The older version: one screenshot in the vault, the others with tags and a reminder"
adb install build/old-app.apk
run_flow "$old/.maestro/last/move-to-vault.yaml"
code=$(grep -rhoE 'Recovery code [0-9A-Z-]{34}' "$RESULTS/move-to-vault" | tail -1 | cut -d ' ' -f 3)
[ -n "$code" ] || fail 'The recovery code is not in the log'
for _ in $(seq 30); do
  if [ "$(query 'SELECT COUNT(*) FROM screenshots WHERE status = 1 AND rules_version > 0')" = "$left" ]; then break; fi
  sleep 2
done
adb shell am force-stop "$APP_ID"
query 'SELECT 1' > /dev/null
/usr/bin/sqlite3 build/app-db/organizer.db "
  UPDATE screenshots SET phash = 'kept' || id, is_favorite = 1, category = 'documents', category_is_manual = 1;
  INSERT INTO tags (id, name) VALUES (1, 'Work');
  INSERT INTO screenshot_tags SELECT id, 1 FROM screenshots;
  INSERT INTO collections (id, name, is_pinned, created_at) VALUES (1, 'Summer', 1, 1);
  INSERT INTO collection_items SELECT 1, id, 1 FROM screenshots;
  INSERT INTO reminders (screenshot_id, fire_at, note) SELECT id, 4102444800000, 'Book it' FROM screenshots;"
put_database
before=$(content)
echo "$before"
[ "$(grep -c '^screenshot|' <<< "$before")" = "$left" ] || fail 'The older version is not ready'
[ "$(vault_items)" = 1 ] || fail 'The older version has nothing in its vault'
old_version=$(query 'PRAGMA user_version')

echo "== The update, killed in the middle several times"
adb install -r build/new-app.apk
for pause in 0.1 0.2 0.3 0.4 0.5 0.6 0.8 1; do
  adb shell am start -n "$APP_ID/.MainActivity" > /dev/null
  sleep "$pause"
  adb shell am force-stop "$APP_ID"
done
run_flow .maestro/last/open-vault.yaml -e "CODE=$code"
adb shell am force-stop "$APP_ID"
new_version=$(query 'PRAGMA user_version')
newest=$(node --experimental-strip-types --no-warnings \
  -e "import('./src/db/migrations.ts').then((file) => console.log(file.MIGRATIONS.length))")
echo "Database version $old_version became $new_version"
if [ "$old_version" = "$new_version" ]; then
  echo "::notice::The database has not changed since the older version, so this update had nothing to convert"
fi
[ "$new_version" = "$newest" ] || fail "The database has version $new_version instead of $newest"
[ "$(query 'PRAGMA integrity_check')" = ok ] || fail 'The database is damaged'
after=$(content)
diff <(echo "$before") <(echo "$after") || fail 'The update changed or lost something'

echo "== Killed during a move into the vault, while Android asks whether to delete the photo"
run_flow .maestro/last/interrupt-move.yaml
adb shell am force-stop "$APP_ID"
[ "$(photos)" = "$left" ] || fail 'A photo was deleted without an answer'
run_flow .maestro/last/open-vault.yaml -e "CODE=$code"
echo "Photos: $(photos). In the vault: $(vault_items)"
# Two copies are better than none, so the finished copy stays.
[ "$(vault_items)" = 2 ] || fail 'The vault lost a finished copy'
adb shell am force-stop "$APP_ID"
[ "$(content)" = "$before" ] || fail 'The interrupted move changed the library'

if grep -E 'FATAL EXCEPTION|SQLITE_CORRUPT' "$RESULTS/logcat.txt"; then exit 1; fi
