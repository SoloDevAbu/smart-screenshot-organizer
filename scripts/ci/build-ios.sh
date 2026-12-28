#!/usr/bin/env bash
# Builds a release app for the iPhone simulator.
source "$(dirname "$0")/common.sh"
xcode=$(ls -d /Applications/Xcode_*.app | grep -viE 'beta|rc' | sort -V | tail -1)
export DEVELOPER_DIR="$xcode/Contents/Developer"
xcodebuild -version
npx expo prebuild --platform ios --no-install --clean
(cd ios && pod install)
xcodebuild -workspace ios/ScreenshotOrganizer.xcworkspace -scheme ScreenshotOrganizer \
  -configuration Release -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath build/derived ARCHS=$(uname -m) ONLY_ACTIVE_ARCH=NO COMPILER_INDEX_STORE_ENABLE=NO \
  CODE_SIGNING_ALLOWED=NO -quiet build
mkdir -p build/ios
rm -rf build/ios/app.app
cp -R build/derived/Build/Products/Release-iphonesimulator/ScreenshotOrganizer.app build/ios/app.app
cp -R build/ios/app.app build/app.app
