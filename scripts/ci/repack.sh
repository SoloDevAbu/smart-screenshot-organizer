#!/usr/bin/env bash
# Puts the current JavaScript into an app that was built earlier from the same native code.
source "$(dirname "$0")/common.sh"
if [ "$1" = ios ]; then
  npx repack-app --platform ios --source-app build/ios/app.app --output build/app.app \
    --embed-bundle-assets
  exit
fi

# repack-app links all Android resources again, which fails after the release build removed unused
# ones. Only the JavaScript differs here, so replacing that one file is enough.
work=$PWD/build/repack
rm -rf "$work"
mkdir -p "$work/assets" "$work/res"
entry=$(node -e "require('expo/scripts/resolveAppEntry')" "$PWD" android absolute)
npx expo export:embed --platform android --dev false --minify false --bytecode true \
  --unstable-transform-profile hermes --entry-file "$entry" \
  --bundle-output "$work/assets/index.android.bundle" --assets-dest "$work/res"
if ! diff build/android/images.txt <(list_images "$work/res"); then
  echo "::error::The bundled images changed, but the Android fingerprint did not. Add their folder to scripts/ci/fingerprint.js."
  exit 1
fi
cp build/android/app.apk "$work/app.apk"
# Stored without compression, as in a normal build, so that Android can load it directly.
(cd "$work" && zip -q -0 app.apk assets/index.android.bundle)
"$(android_tool zipalign)" -f -P 16 4 "$work/app.apk" build/app.apk
"$(android_tool apksigner)" sign --ks node_modules/@expo/repack-app/dist/debug.keystore \
  --ks-pass pass:android build/app.apk
