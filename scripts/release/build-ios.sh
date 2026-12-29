#!/usr/bin/env bash
# Builds the app for real iPhones and iPads, without Apple's signature. Usage: build-ios.sh 42
source "$(dirname "$0")/../ci/common.sh"
min_sdk=26 # App Store, since April 28, 2026
out=$PWD/build/release
archive=$out/ScreenshotOrganizer.xcarchive
mkdir -p "$out"
xcode=$(ls -d /Applications/Xcode_*.app | grep -viE 'beta|rc' | sort -V | tail -1)
export DEVELOPER_DIR="$xcode/Contents/Developer"
xcodebuild -version
scripts/release/set-build-number.sh "$1"
npx expo prebuild --platform ios --no-install --clean
(cd ios && pod install)
xcodebuild archive -workspace ios/ScreenshotOrganizer.xcworkspace -scheme ScreenshotOrganizer \
  -configuration Release -destination 'generic/platform=iOS' -archivePath "$archive" \
  -derivedDataPath build/derived COMPILER_INDEX_STORE_ENABLE=NO CODE_SIGNING_ALLOWED=NO -quiet

app=$archive/Products/Applications/ScreenshotOrganizer.app
info() { /usr/libexec/PlistBuddy -c "Print :$1" "$app/$2"; }
fail() { echo "::error::$1"; exit 1; }

# The later signing step reads what the app is entitled to from its signature. This one contains
# only that, and no identity. Inner parts come first, because the outer signature covers them.
sign_parts() {
  local part name entitlements
  find "$app" -depth \( -name '*.framework' -o -name '*.dylib' -o -name '*.appex' \) -print
  echo "$app"
}
sign_parts | while read -r part; do
  name=$(basename "${part%.*}")
  entitlements=()
  if [[ $part == *.app || $part == *.appex ]]; then
    file=$(find ios -name "$name.entitlements" -not -path 'ios/Pods/*' | head -1)
    [ -n "$file" ] || fail "No entitlements file for $name"
    entitlements=(--entitlements "$file")
  fi
  codesign --force --sign - --generate-entitlement-der ${entitlements[@]+"${entitlements[@]}"} "$part"
done
codesign --verify --deep --strict "$app"

[ "$(info CFBundleVersion Info.plist)" = "$1" ] || fail "Wrong build number"
sdk=$(info DTPlatformVersion Info.plist)
[ "${sdk%%.*}" -ge $min_sdk ] || fail "Built with the iOS $sdk SDK, needs $min_sdk"
[ "$(lipo -archs "$app/ScreenshotOrganizer")" = arm64 ] || fail "Not built for real iPhones"
for key in NSPhotoLibraryUsageDescription NSPhotoLibraryAddUsageDescription NSFaceIDUsageDescription \
  NSCalendarsUsageDescription; do
  text=$(info "$key" Info.plist) || fail "The app does not explain $key, so iOS would close it"
  echo "$key: $text"
done
# Apple refuses apps that use these system functions without a reason in the privacy file.
plutil -p "$app/PrivacyInfo.xcprivacy"
for kind in UserDefaults FileTimestamp DiskSpace SystemBootTime; do
  grep -q "NSPrivacyAccessedAPICategory$kind" "$app/PrivacyInfo.xcprivacy" || fail "No reason for $kind"
done
# A plain folder would lose links and permissions on its way to the signing job.
tar -czf "$out/ScreenshotOrganizer-unsigned.xcarchive.tar.gz" -C "$out" "$(basename "$archive")"
echo "iPhone: build $1 with the iOS $sdk SDK, $(du -sm "$app" | cut -f1) MB installed, unsigned" |
  tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"
