#!/usr/bin/env bash
# Installs the release app on an iPhone simulator and runs the main user flows.
source "$(dirname "$0")/common.sh"
app=$PWD/$1
source scripts/ci/simulator.sh

step "Installing the app"
twice limit 240 xcrun simctl install "$device" "$app"
# iOS recognizes screenshots by a comment inside the file, which these images have.
date_test_images
twice limit 240 xcrun simctl addmedia "$device" .maestro/media/*.png
# On a busy Mac, Photos has given no image to anybody for the first 10 minutes after the simulator
# started. The app says so and tries again, but the flows would fail. So this waits until the app has
# read every test image once. Usually that takes seconds.
wait_for_photos() {
  local goal database start=$SECONDS finished=0 waiting=0 given_up=0 said=0
  goal=$(find .maestro/media -name '*.png' | wc -l)
  database="$(xcrun simctl get_app_container "$device" "$APP_ID" data)/Library/Application Support/database/organizer.db"
  xcrun simctl privacy "$device" grant photos "$APP_ID"
  limit 90 xcrun simctl launch "$device" "$APP_ID"
  while [ "$finished" -lt "$goal" ]; do
    if [ $((SECONDS - start)) -gt 600 ]; then
      echo "::error::Photos handed over only $finished of $goal images in 10 minutes"
      return 1
    fi
    sleep 2
    if [ $((SECONDS - start)) -ge $((said + 60)) ]; then
      said=$((SECONDS - start))
      echo "${said}s: $finished read, $waiting waiting, $given_up given up, load$(uptime | sed 's/.*averages*://')"
    fi
    # Asking for a file that is not there yet would create it.
    [ -f "$database" ] || continue
    IFS='|' read -r finished waiting given_up < <(/usr/bin/sqlite3 -readonly -cmd '.timeout 5000' "$database" \
      'SELECT COUNT(*) FILTER (WHERE status = 1), COUNT(*) FILTER (WHERE status = 0), COUNT(*) FILTER (WHERE status = 3) FROM screenshots') ||
      { finished=0; continue; }
    # After three tries the app leaves an image alone until it is opened again. Never stop it in the
    # middle of a try: it would take that for a crash caused by the image.
    if [ "$waiting" = 0 ] && [ "$given_up" != 0 ]; then
      xcrun simctl terminate "$device" "$APP_ID" || true
      limit 90 xcrun simctl launch "$device" "$APP_ID"
      sleep 10 # Until it has put them back in the queue.
    fi
  done
  step "The app read all $goal test images after $((SECONDS - start)) s"
  xcrun simctl terminate "$device" "$APP_ID" || true
  if [ $((SECONDS - start)) -gt 120 ]; then photos_log; fi
}
# What the system's own photo service did meanwhile.
photos_log() {
  step "What the Mac and Photos were doing"
  ps -Aro %cpu,time,comm | sed -n 1,15p | sed 's| /.*RuntimeRoot| |' ; ps -Aro time,comm | sort -r | sed -n 1,15p
  xcrun simctl io "$device" screenshot "$RESULTS/photos.png" || true
  log_images
  xcrun simctl spawn "$device" log show --last 20m --style compact --predicate \
    'process == "assetsd" OR (process == "ScreenshotOrganizer" AND subsystem IN {"com.apple.photos.backend", "com.facebook.react.log"})' \
    > "$RESULTS/photos.txt" || true
  grep -cE . "$RESULTS/photos.txt" || true
  grep -E ' (E|F|Er|Fa) ' "$RESULTS/photos.txt" | cut -c1-300 | tail -40 || true
  tail -40 "$RESULTS/photos.txt" | cut -c1-300
}
step "Waiting for Photos"
wait_for_photos || { photos_log; exit 1; }
# The vault needs Face ID: switch it on, and show the simulator a matching face every second. A small
# program does it from inside. Starting `notifyutil` each time took up to 19 seconds on a busy Mac,
# and Face ID can give up before that.
xcrun --sdk iphonesimulator clang -target "$(uname -m)-apple-ios17.0-simulator" \
  -o build/show-face scripts/ci/show-face.c
face_pid=
stop_faces() { if [ -n "$face_pid" ]; then kill "$face_pid" 2> /dev/null || true; fi; }
show_faces() {
  stop_faces
  xcrun simctl spawn "$device" notifyutil -s com.apple.BiometricKit.enrollmentChanged 1
  xcrun simctl spawn "$device" notifyutil -p com.apple.BiometricKit.enrollmentChanged
  xcrun simctl spawn "$device" "$PWD/build/show-face" > "$RESULTS/faces.txt" 2>&1 &
  face_pid=$!
}
trap stop_faces EXIT
show_faces
step "Running the flows"
report_failure() {
  step "Failed"
  cat "$RESULTS/faces.txt"
  xcrun simctl io "$device" screenshot "$RESULTS/final-screen.png" || true
  # What every thread of the app is waiting for, in case it is stuck.
  sample "$(pgrep -x ScreenshotOrganizer | tail -1)" 1 -mayDie -file "$RESULTS/threads.txt" \
    > /dev/null 2>&1 || true
  sed '/^Total number/,$d' "$RESULTS/threads.txt" 2> /dev/null | cut -c1-200 || true
  log_images
  find "$RESULTS/maestro" -name maestro.log -exec tail -40 {} +
  xcrun simctl spawn "$device" log show --last 5m --predicate \
    'process == "ScreenshotOrganizer" AND subsystem != "com.apple.dt.xctest"' > "$RESULTS/log.txt" || true
  tail -150 "$RESULTS/log.txt" | cut -c1-300
  # Maestro also reports a slow start as a crash. A real one leaves a report.
  cp ~/Library/Logs/DiagnosticReports/ScreenshotOrganizer* "$RESULTS/" 2> /dev/null &&
    head -c 6000 "$RESULTS"/ScreenshotOrganizer* || step "The app did not crash"
  step "The program that receives images from other apps"
  xcrun simctl spawn "$device" log show --last 40m --style compact --predicate \
    'process == "ShareExtension" OR (eventMessage CONTAINS "ShareExtension" AND process IN {"SpringBoard", "runningboardd", "pkd", "ReportCrash"})' \
    > "$RESULTS/share-extension.txt" || true
  head -80 "$RESULTS/share-extension.txt" | cut -c1-300
  head -c 6000 ~/Library/Logs/DiagnosticReports/ShareExtension* 2> /dev/null || true
  step "What iOS did with reminders"
  xcrun simctl spawn "$device" log show --last 10m --style compact --predicate \
    'process == "SpringBoard" AND eventMessage CONTAINS "com.solodevabu.screenshotorganizer"' |
    grep -iE 'notif|launch|open|bootstrap' | tail -80 | cut -c1-300 || true
  # Shows whether a tap reached the app, whether iOS asked for access to photos, and what the app
  # itself reported.
  step "Taps, photo permission and the app's own errors"
  find "$RESULTS/maestro" -name maestro.log -exec grep -E 'Tap on|Try tapping|etting permissions' {} + | cut -c1-200 || true
  xcrun simctl spawn "$device" log show --last 40m --predicate \
    'process == "tccd" AND eventMessage CONTAINS "AUTHREQ_PROMPTING"' | cut -c1-300 || true
  xcrun simctl spawn "$device" log show --last 40m --predicate \
    'process == "ScreenshotOrganizer" AND subsystem == "com.facebook.react.log"' | cut -c1-300 || true
  exit 1
}
run_with_driver .maestro || report_failure
# The form for a new event, which .maestro/quick-actions.yaml opens at its end.
if ! xcrun simctl spawn "$device" log show --last 40m --predicate \
  'process == "ScreenshotOrganizer" AND eventMessage CONTAINS "UIHostedScene-com.apple.calendar.EventKitUIRemoteUIExtension"' |
  grep 'ScreenshotOrganizer: (.*EventKitUIRemoteUIExtension' > /dev/null; then
  echo "::error::The calendar form did not open"
  report_failure
fi
run_with_driver .maestro/last/reminders.yaml || report_failure
run_with_driver .maestro/last/cleanup.yaml || report_failure
run_with_driver .maestro/last/move-to-vault.yaml || report_failure
step "Installing the app over itself, as an update does"
# iOS then moves the app's files to another folder. Stored addresses must still work.
twice limit 240 xcrun simctl install "$device" "$app"
# A second try restarts the simulator, which forgets about the face.
show_faces
run_with_driver .maestro/last/open-vault.yaml || report_failure
step "Taking pictures with the largest text, in dark mode"
xcrun simctl ui "$device" appearance dark
xcrun simctl ui "$device" content_size accessibility-extra-extra-extra-large
run_with_driver .maestro/last/large-text.yaml || report_failure
log_images
check_viewer_image
step "Looking for the moved screenshot in the app's files"
node scripts/ci/check-vault-data.mjs \
  "$(xcrun simctl get_app_container "$device" "$APP_ID" data)" "$MOVED_IMAGE"
