#!/usr/bin/env bash
# Builds a release APK for the emulator and runs the Kotlin unit tests.
source "$(dirname "$0")/common.sh"
npx expo prebuild --platform android --no-install --clean
cd android
gradle :app:assembleRelease :screenshot-engine:testReleaseUnitTest \
  -PreactNativeArchitectures=x86_64
cd ..
mkdir -p build/android
cp android/app/build/outputs/apk/release/app-release.apk build/android/app.apk
cp build/android/app.apk build/app.apk

# repack.sh compares its images with these.
list_images android/app/build/generated/res/react/release > build/android/images.txt
[ -s build/android/images.txt ]
