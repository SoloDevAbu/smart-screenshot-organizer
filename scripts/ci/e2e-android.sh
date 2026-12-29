#!/usr/bin/env bash
# Installs the release app on an emulator in airplane mode and runs the main user flows.
source "$(dirname "$0")/common.sh"
image='system-images;android-34;default;x86_64'
sdk="$ANDROID_HOME/cmdline-tools/latest/bin"
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
export ANDROID_AVD_HOME="$HOME/.android/avd"

# GitHub's Linux machines have hardware acceleration, but it is not open to normal users.
echo 'KERNEL=="kvm", GROUP="kvm", MODE="0666", OPTIONS+="static_node=kvm"' |
  sudo tee /etc/udev/rules.d/99-kvm.rules > /dev/null
sudo udevadm control --reload-rules
sudo udevadm trigger --name-match=kvm

mkdir -p "$ANDROID_AVD_HOME"
# Downloads from Google are sometimes cut off.
install_emulator() {
  local attempt
  for attempt in 1 2 3; do
    echo y | "$sdk/sdkmanager" --install "$image" emulator platform-tools > /dev/null && return
    sleep $((attempt * 5))
  done
  return 1
}
install_emulator &
install_maestro
wait $!
echo no | "$sdk/avdmanager" create avd --force --name ci --package "$image" --device pixel_6 > /dev/null
emulator -avd ci -no-window -no-audio -no-boot-anim -no-snapshot -no-metrics -gpu swiftshader_indirect \
  -memory 3072 -cores 4 > "$RESULTS/emulator.log" 2>&1 &
emulator_pid=$!
finish() {
  local status=$?
  set +e
  if [ $status != 0 ]; then
    tail -40 "$RESULTS/emulator.log"
    timeout 20 adb logcat -d > "$RESULTS/logcat.txt" || true
    grep -E ' E AndroidRuntime| F DEBUG|ReactNativeJS|WM-' "$RESULTS/logcat.txt" | tail -80
    echo "What Android did with the app:"
    grep -E "$APP_ID|ANR in|keystore2" "$RESULTS/logcat.txt" | grep -vE 'WM-|Maestro' | tail -120 | cut -c1-300
  fi
  log_images
  kill $emulator_pid 2> /dev/null || true
  exit $status
}
trap finish EXIT

timeout 240 adb wait-for-device shell 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 1; done'
adb shell cmd connectivity airplane-mode enable
for scale in window_animation_scale transition_animation_scale animator_duration_scale; do
  adb shell settings put global $scale 0
done
# The vault only works on a phone with a screen lock. .maestro/vault.yaml types this PIN.
adb shell locksettings set-pin 1379
adb shell svc power stayon true
adb install "$1"
adb shell mkdir -p /sdcard/Pictures/Screenshots
date_test_images
adb push .maestro/media/. /sdcard/Pictures/Screenshots/
adb shell content call --uri content://media --method scan_volume --arg external_primary > /dev/null
adb logcat -c

maestro test --no-ansi --test-output-dir "$RESULTS/maestro" --debug-output "$RESULTS/maestro" .maestro
check_viewer_image

# The background worker must have run offline once, and must be scheduled again without waiting for
# a network.
adb logcat -d > "$RESULTS/logcat.txt"
if ! grep -q 'Worker result SUCCESS.*IndexWorker' "$RESULTS/logcat.txt"; then
  echo "::error::Background indexing did not run"; exit 1
fi
adb shell dumpsys jobscheduler "$APP_ID" > "$RESULTS/jobs.txt"
constraints=$(sed '/^ *Active jobs:/,$d' "$RESULTS/jobs.txt" |
  grep -A12 "Service: $APP_ID/androidx.work" | grep -m1 'Required constraints:' || true)
echo "Background indexing: $constraints"
if [ -z "$constraints" ]; then echo "::error::Background indexing is not scheduled"; exit 1; fi
if [[ $constraints == *CONNECTIVITY* ]]; then
  echo "::error::Background indexing waits for a network"; exit 1
fi

adb shell am start -W -S -n "$APP_ID/.MainActivity" | tee "$RESULTS/startup.txt"
sleep 5
adb shell dumpsys meminfo "$APP_ID" | tee "$RESULTS/memory.txt" | grep -E 'TOTAL PSS|Native Heap|Java Heap' || true
adb logcat -d > "$RESULTS/logcat.txt"
if grep -E 'FATAL EXCEPTION|SQLITE_CORRUPT' "$RESULTS/logcat.txt"; then exit 1; fi

# Move a screenshot into the vault, and look for it in everything the app has stored.
run_last_flow() {
  local flow=$1
  shift
  maestro test --no-ansi --test-output-dir "$RESULTS/$flow" --debug-output "$RESULTS/$flow" "$@" \
    ".maestro/last/$flow.yaml"
}
run_last_flow move-to-vault
code=$(grep -rhoE 'Recovery code [0-9A-Z-]{34}' "$RESULTS/move-to-vault" | tail -1 | cut -d ' ' -f 3)
[ -n "$code" ] || { echo "::error::The recovery code is not in the log"; exit 1; }
adb root > /dev/null
timeout 60 adb wait-for-device
mkdir -p build/app-data
adb exec-out tar -c -C /data/data "$APP_ID" 2> /dev/null | tar -x -C build/app-data
node scripts/ci/check-vault-data.mjs build/app-data "$MOVED_IMAGE"

# Removing the screen lock destroys the key on the phone. The recovery code must open the vault.
adb shell locksettings clear --old 1379
adb shell locksettings set-pin 1379
run_last_flow recover-vault -e "CODE=$code"
