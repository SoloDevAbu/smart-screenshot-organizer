#!/usr/bin/env bash
# Both stores refuse a build number they have seen before. Usage: set-build-number.sh 42
source "$(dirname "$0")/../ci/common.sh"
[[ $1 =~ ^[1-9][0-9]*$ ]] || { echo "::error::Not a build number: $1"; exit 1; }
node - "$1" <<'JS'
const fs = require('node:fs');
const config = JSON.parse(fs.readFileSync('app.json', 'utf8'));
config.expo.android.versionCode = Number(process.argv[2]);
config.expo.ios.buildNumber = process.argv[2];
fs.writeFileSync('app.json', `${JSON.stringify(config, null, 2)}\n`);
JS
