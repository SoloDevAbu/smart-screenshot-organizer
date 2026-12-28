#!/usr/bin/env bash
# Builds a release APK for the emulator and runs the Kotlin unit tests.
source "$(dirname "$0")/common.sh"
npx expo prebuild --platform android --no-install --clean
cd android
./gradlew :app:assembleRelease :screenshot-engine:testReleaseUnitTest \
  -PreactNativeArchitectures=x86_64 --no-daemon --console=plain
cd ..
mkdir -p build/android
cp android/app/build/outputs/apk/release/app-release.apk build/android/app.apk
cp build/android/app.apk build/app.apk
