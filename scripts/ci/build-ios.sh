#!/usr/bin/env bash
# "simulator" builds the release app that the tests use. "device" only checks that it also compiles
# for real iPhones, which have another processor than GitHub's Macs.
source "$(dirname "$0")/common.sh"
case $1 in
  simulator) sdk=iphonesimulator platform='iOS Simulator' arch=$(uname -m) ;;
  device) sdk=iphoneos platform=iOS arch=arm64 ;;
  *) echo "Usage: build-ios.sh simulator|device"; exit 1 ;;
esac
xcode=$(ls -d /Applications/Xcode_*.app | grep -viE 'beta|rc' | sort -V | tail -1)
export DEVELOPER_DIR="$xcode/Contents/Developer"
xcodebuild -version
npx expo prebuild --platform ios --no-install --clean
(cd ios && pod install)
xcodebuild -workspace ios/ScreenshotOrganizer.xcworkspace -scheme ScreenshotOrganizer \
  -configuration Release -sdk "$sdk" -destination "generic/platform=$platform" \
  -derivedDataPath build/derived ARCHS="$arch" ONLY_ACTIVE_ARCH=NO COMPILER_INDEX_STORE_ENABLE=NO \
  CODE_SIGNING_ALLOWED=NO -quiet build
[ "$1" = simulator ] || exit 0
mkdir -p build/ios
rm -rf build/ios/app.app
cp -R build/derived/Build/Products/Release-iphonesimulator/ScreenshotOrganizer.app build/ios/app.app
cp -R build/ios/app.app build/app.app
