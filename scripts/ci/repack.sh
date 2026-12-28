#!/usr/bin/env bash
# Puts the current JavaScript into an app that was built earlier from the same native code.
# Android needs bundle-android.sh to run first.
source "$(dirname "$0")/common.sh"
if [ "$1" = ios ]; then
  npx repack-app --platform ios --source-app build/ios/app.app --output build/app.app \
    --embed-bundle-assets
  exit
fi

# repack-app links all Android resources again, which fails after the release build removed unused
# ones. Only the JavaScript differs here, so replacing that one file is enough.
apk=$PWD/build/unsigned.apk
cp build/android/app.apk "$apk"
# Stored without compression, as in a normal build, so that Android can load it directly.
(cd build/bundle && zip -q -0 "$apk" assets/index.android.bundle)
"$(android_tool zipalign)" -f -P 16 4 "$apk" build/app.apk
"$(android_tool apksigner)" sign --ks node_modules/@expo/repack-app/dist/debug.keystore \
  --ks-pass pass:android build/app.apk
