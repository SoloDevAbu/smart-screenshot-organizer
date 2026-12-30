# Starts an Android emulator in airplane mode, and prints its logs if the script fails. Source it
# after common.sh.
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
adb shell svc power stayon true

# What the app's scheduled background work waits for. Empty when nothing is scheduled.
background_constraints() {
  adb shell dumpsys jobscheduler "$APP_ID" > "$RESULTS/jobs.txt"
  sed '/^ *Active jobs:/,$d' "$RESULTS/jobs.txt" |
    grep -A12 "Service: $APP_ID/androidx.work" | grep -m1 'Required constraints:' || true
}
