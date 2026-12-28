#!/usr/bin/env bash
# Builds what a modern phone downloads (one processor type) and compares it with the limit.
source "$(dirname "$0")/common.sh"
limit_mb=40
npx expo prebuild --platform android --no-install --clean
(cd android && ./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a --no-daemon --console=plain)
apk=android/app/build/outputs/apk/release/app-release.apk
# Google Play compresses the download. gzip on the whole file comes close.
bytes=$(gzip -9 -c "$apk" | wc -c)
echo "Installed file: $(($(wc -c < "$apk") / 1000000)) MB, download: $((bytes / 1000000)) MB" | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"
unzip -lv "$apk" | sort -k3 -n -r | sed -n 1,15p
"$(android_tool zipalign)" -c -P 16 4 "$apk" || { echo "::error::Not aligned for 16 KB memory pages"; exit 1; }
[ "$bytes" -le $((limit_mb * 1000000)) ] || { echo "::error::Download is over $limit_mb MB"; exit 1; }
