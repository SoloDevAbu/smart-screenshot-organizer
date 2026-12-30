#!/usr/bin/env bash
# Opens every screen on the running emulator, and checks that a finger can hit and a screen reader
# can name everything on it. Then takes pictures with the largest text, in dark mode.
source "$(dirname "$0")/common.sh"
dump=build/screen.xml

# Add new screens here: a name, and the address below src/app.
SCREENS=(
  library:
  search:search
  search-results:search
  collections:collections
  favorites:album/favorites
  settings:settings
  storage:cleanup
  copies:cleanup/copies
  detail:screenshot/1
  viewer:viewer/1
  reminder:reminder/1
  reminders:reminders
  vault:vault
)

# Android refuses while something on the screen is still moving.
read_screen() {
  for _ in 1 2 3 4 5; do
    adb shell uiautomator dump /sdcard/screen.xml 2>&1 | grep -q 'dumped to' &&
      adb pull /sdcard/screen.xml "$dump" > /dev/null 2>&1 && return
    sleep 1
  done
  echo "::error::Could not read the screen"
  return 1
}

open_screen() {
  adb shell am start -W -a android.intent.action.VIEW -d "screenshotorganizer://${1#*:}" "$APP_ID" > /dev/null
  sleep 2
}

adb shell am force-stop "$APP_ID"
adb shell pm clear "$APP_ID" > /dev/null
for permission in READ_MEDIA_IMAGES READ_MEDIA_VISUAL_USER_SELECTED; do
  adb shell pm grant "$APP_ID" "android.permission.$permission"
done
adb shell am start -W -n "$APP_ID/.MainActivity" > /dev/null
for _ in $(seq 20); do
  read_screen
  if grep -q screenshot-tile "$dump"; then break; fi
done

density=$(adb shell wm density | grep -oE '[0-9]+' | tail -1)
status=0
visit_all() {
  local kind=$1 screen name
  for screen in "${SCREENS[@]}"; do
    name=${screen%%:*}
    open_screen "$screen"
    if [ "$name" = search-results ]; then
      # Chooses "Last 7 days", for the filters and the summary.
      node scripts/ci/check-screen.mjs --find 'Last 7 days' "$dump" | xargs adb shell input tap
      sleep 2
    fi
    read_screen
    # Once, Android described a screen as empty that was only just opening. It gets one more chance.
    if ! grep -q "package=\"$APP_ID\"[^>]*clickable=\"true\"" "$dump"; then
      echo "Android found nothing to tap yet on \"$name\""
      sleep 2
      read_screen
    fi
    if ! node scripts/ci/check-screen.mjs "$name, $kind" "$dump" "$density"; then
      status=1
      adb exec-out screencap -p > "$RESULTS/problem-$name.png"
      echo "In front: $(adb shell dumpsys activity activities | grep -m1 topResumedActivity || true)"
      cut -c1-1500 "$dump"
    fi
    if [ "$kind" = 'large text' ] && [ "$name" != vault ]; then
      adb exec-out screencap -p > "$RESULTS/large-text-$name.png"
    fi
  done
}

visit_all 'normal text'
adb shell settings put system font_scale 2.0
adb shell cmd uimode night yes > /dev/null
adb shell am force-stop "$APP_ID"
visit_all 'large text'
adb shell settings put system font_scale 1.0
adb shell cmd uimode night no > /dev/null
# A crash while a screen opens would otherwise only show as an empty screen.
adb logcat -d > "$RESULTS/logcat-screens.txt"
if grep -A25 -E "AndroidRuntime: Process: $APP_ID|>>> $APP_ID <<<" "$RESULTS/logcat-screens.txt" | cut -c1-300; then
  echo "::error::The app crashed"; status=1
fi
exit $status
