#!/usr/bin/env bash
# "dependencies" compiles this repository's Kotlin modules and everything they need. "modules" then
# compiles only the modules again, because the code scanner sees nothing but real compilation.
source "$(dirname "$0")/common.sh"
if [ "$1" = dependencies ]; then
  npx expo prebuild --platform android --no-install --clean
  rerun=
else
  rerun=--rerun
fi
cd android
gradle :screenshot-engine:compileReleaseKotlin $rerun :private-vault:compileReleaseKotlin $rerun \
  :phone-actions:compileReleaseKotlin $rerun \
  --no-build-cache
