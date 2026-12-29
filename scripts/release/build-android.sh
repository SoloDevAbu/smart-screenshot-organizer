#!/usr/bin/env bash
# Builds the Android app bundle for Google Play, without a signature. Usage: build-android.sh 42
source "$(dirname "$0")/../ci/common.sh"
min_target=36 # Google Play, since August 31, 2026
out=build/release
mkdir -p "$out"
scripts/release/set-build-number.sh "$1"
npx expo prebuild --platform android --no-install --clean
# The APK has the same content. It is only there for the checks below.
(cd android && gradle :app:bundleRelease :app:assembleRelease \
  -PreactNativeArchitectures=arm64-v8a,armeabi-v7a,x86_64)
apk=android/app/build/outputs/apk/release/app-release.apk
bundle=$out/screenshot-organizer-unsigned.aab
cp android/app/build/outputs/bundle/release/app-release.aab "$bundle"

scripts/ci/check-permissions.sh "$apk"
badging=$("$(android_tool aapt2)" dump badging "$apk")
target=$(sed -n "s/^targetSdkVersion:'\([0-9]*\)'/\1/p" <<< "$badging")
code=$(sed -n "s/^package:.* versionCode='\([0-9]*\)'.*/\1/p" <<< "$badging")
[ "$target" -ge $min_target ] || { echo "::error::Targets Android API $target, needs $min_target"; exit 1; }
[ "$code" = "$1" ] || { echo "::error::Build number is $code, not $1"; exit 1; }
if grep -q application-debuggable <<< "$badging"; then echo "::error::Debuggable"; exit 1; fi
"$(android_tool zipalign)" -c -P 16 4 "$apk" || { echo "::error::Not aligned for 16 KB memory pages"; exit 1; }

# Gradle signs with a public test key. Google Play would refuse it, so it goes.
zip -q -d "$bundle" 'META-INF/*.SF' 'META-INF/*.RSA' 'META-INF/MANIFEST.MF'
echo "Android: build $code for API $target, $(($(wc -c < "$bundle") / 1000000)) MB, unsigned" |
  tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"
