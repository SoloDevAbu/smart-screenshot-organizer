#!/usr/bin/env bash
# Bundles the JavaScript for repack.sh and prints a hash of the images it uses. Android compiles
# images into the app's resources, so an earlier build fits only if it has the same ones.
source "$(dirname "$0")/common.sh"
out=$PWD/build/bundle
rm -rf "$out"
mkdir -p "$out/assets" "$out/res"
entry=$(node -e "require('expo/scripts/resolveAppEntry')" "$PWD" android absolute)
npx expo export:embed --platform android --dev false --minify false --bytecode true \
  --unstable-transform-profile hermes --entry-file "$entry" \
  --bundle-output "$out/assets/index.android.bundle" --assets-dest "$out/res" >&2
cd "$out/res"
find . -type f -exec shasum -a 256 {} + | LC_ALL=C sort -k 2 | shasum -a 256 | cut -c1-16
