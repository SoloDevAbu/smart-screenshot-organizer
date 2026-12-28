#!/usr/bin/env bash
# Builds a release app for the iPhone simulator.
source "$(dirname "$0")/common.sh"
xcode=$(ls -d /Applications/Xcode_*.app | grep -viE 'beta|rc' | sort -V | tail -1)
export DEVELOPER_DIR="$xcode/Contents/Developer"
xcodebuild -version

# Most of the time goes into C++ of libraries that rarely change. ccache keeps the results.
command -v ccache > /dev/null || HOMEBREW_NO_AUTO_UPDATE=1 brew install --quiet ccache
export USE_CCACHE=1 CCACHE_DIR=$PWD/build/ccache CCACHE_MAXSIZE=500M
ccache --zero-stats

npx expo prebuild --platform ios --no-install --clean
(cd ios && pod install)
xcodebuild -workspace ios/ScreenshotOrganizer.xcworkspace -scheme ScreenshotOrganizer \
  -configuration Release -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath build/derived ARCHS=arm64 ONLY_ACTIVE_ARCH=NO COMPILER_INDEX_STORE_ENABLE=NO \
  CODE_SIGNING_ALLOWED=NO -quiet build
ccache --show-stats
mkdir -p build/ios
rm -rf build/ios/app.app
cp -R build/derived/Build/Products/Release-iphonesimulator/ScreenshotOrganizer.app build/ios/app.app
cp -R build/ios/app.app build/app.app
