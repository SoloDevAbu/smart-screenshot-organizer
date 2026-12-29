#!/usr/bin/env bash
# Signs the archive for the App Store. Usage: sign-ios.sh archive.tar.gz output-folder
# Needs APPLE_API_KEY (the text of the .p8 file), APPLE_API_KEY_ID, APPLE_API_ISSUER_ID and
# APPLE_TEAM_ID. Apple keeps the certificate itself, so there is none to store here.
set -euo pipefail
summary=${GITHUB_STEP_SUMMARY:-/dev/null}
for name in APPLE_API_KEY APPLE_API_KEY_ID APPLE_API_ISSUER_ID APPLE_TEAM_ID; do
  if [ -z "${!name:-}" ]; then
    echo "iPhone: not signed, because the secret $name is missing. See docs/release.md." | tee -a "$summary"
    exit 0
  fi
done
umask 077
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
# The archive comes from a job that runs code from many packages, so it gets a folder of its own.
mkdir "$work/archive"
tar -xzf "$1" -C "$work/archive"
printf '%s\n' "$APPLE_API_KEY" > "$work/key.p8"
xcode=$(ls -d /Applications/Xcode_*.app | grep -viE 'beta|rc' | sort -V | tail -1)
export DEVELOPER_DIR="$xcode/Contents/Developer"
# "export" writes a file. The other choice, "upload", would send the app to Apple.
cat > "$work/options.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>method</key><string>app-store-connect</string>
  <key>destination</key><string>export</string>
  <key>signingStyle</key><string>automatic</string>
  <key>teamID</key><string>$APPLE_TEAM_ID</string>
  <key>manageAppVersionAndBuildNumber</key><false/>
</dict>
</plist>
PLIST
xcodebuild -exportArchive -archivePath "$work/archive/ScreenshotOrganizer.xcarchive" -exportPath "$work/out" \
  -exportOptionsPlist "$work/options.plist" -allowProvisioningUpdates \
  -authenticationKeyPath "$work/key.p8" -authenticationKeyID "$APPLE_API_KEY_ID" \
  -authenticationKeyIssuerID "$APPLE_API_ISSUER_ID"
unzip -q "$work"/out/*.ipa -d "$work/check"
codesign --verify --deep --strict "$work"/check/Payload/*.app
# Without their shared folder, images from other apps would never arrive.
for part in "$work"/check/Payload/*.app "$work"/check/Payload/*.app/PlugIns/ShareExtension.appex; do
  codesign -d --entitlements - --xml "$part" 2> /dev/null | grep -q 'group.com.solodevabu' ||
    { echo "::error::$(basename "$part") was signed without its App Group. See docs/release.md."; exit 1; }
done
mkdir -p "$2"
cp "$work"/out/*.ipa "$2/ScreenshotOrganizer.ipa"
echo "iPhone: signed" | tee -a "$summary"
