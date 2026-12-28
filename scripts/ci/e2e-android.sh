#!/usr/bin/env bash
# Installs the release app on an emulator in airplane mode and runs the main user flows.
source "$(dirname "$0")/common.sh"
image='system-images;android-34;default;x86_64'
sdk="$ANDROID_HOME/cmdline-tools/latest/bin"
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"

# GitHub's Linux machines have hardware acceleration, but it is not open to normal users.
echo 'KERNEL=="kvm", GROUP="kvm", MODE="0666", OPTIONS+="static_node=kvm"' |
  sudo tee /etc/udev/rules.d/99-kvm.rules > /dev/null
sudo udevadm control --reload-rules
sudo udevadm trigger --name-match=kvm

(yes || true) | "$sdk/sdkmanager" --install "$image" emulator platform-tools > /dev/null &
install_maestro
wait $!
echo no | "$sdk/avdmanager" create avd --force --name ci --package "$image" --device pixel_6 > /dev/null
emulator -avd ci -no-window -no-audio -no-boot-anim -no-snapshot -no-metrics -gpu swiftshader_indirect \
  -memory 3072 -cores 4 > "$RESULTS/emulator.log" 2>&1 &
emulator_pid=$!
trap 'kill $emulator_pid 2> /dev/null || true' EXIT

timeout 300 adb wait-for-device shell 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 1; done'
adb shell cmd connectivity airplane-mode enable
for scale in window_animation_scale transition_animation_scale animator_duration_scale; do
  adb shell settings put global $scale 0
done
adb install "$1"
adb logcat -c
save_log() { adb logcat -d > "$RESULTS/logcat.txt" || true; }

maestro test --no-ansi --test-output-dir "$RESULTS/maestro" --debug-output "$RESULTS/maestro" .maestro ||
  { save_log; exit 1; }

# The background worker must be scheduled, must not wait for a network, and must succeed offline.
job=$(adb shell dumpsys jobscheduler "$APP_ID")
echo "$job" > "$RESULTS/jobs.txt"
id=$(echo "$job" | sed -n "s/.*JOB #u0a[0-9]*\/\([0-9]*\):.*$APP_ID.*/\1/p" | head -1)
if [ -z "$id" ]; then echo "::error::Background indexing is not scheduled"; save_log; exit 1; fi
if echo "$job" | grep -E 'Required constraints:.*CONNECTIVITY'; then
  echo "::error::Background indexing waits for a network"; exit 1
fi

adb shell am start -W -S -n "$APP_ID/.MainActivity" | tee "$RESULTS/startup.txt"
sleep 5
adb shell dumpsys meminfo "$APP_ID" | tee "$RESULTS/memory.txt" | grep -E 'TOTAL PSS|Native Heap|Java Heap' || true
save_log
if grep -E 'FATAL EXCEPTION|SQLITE_CORRUPT' "$RESULTS/logcat.txt"; then exit 1; fi
