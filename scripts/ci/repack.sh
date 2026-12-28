#!/usr/bin/env bash
# Puts the current JavaScript into an app that was built earlier from the same native code.
source "$(dirname "$0")/common.sh"
if [ "$1" = android ]; then
  npx repack-app --platform android --source-app build/android/app.apk --output build/app.apk \
    --android-build-tools-dir "$(dirname "$(android_tool aapt2)")" --embed-bundle-assets
else
  npx repack-app --platform ios --source-app build/ios/app.app --output build/app.app \
    --embed-bundle-assets
fi
