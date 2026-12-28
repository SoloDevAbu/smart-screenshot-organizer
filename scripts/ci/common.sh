# Shared by the CI scripts. Source it from the repository root.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
export EXPO_NO_TELEMETRY=1 MAESTRO_CLI_NO_ANALYTICS=1 MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED=true
APP_ID=com.solodevabu.screenshotorganizer
RESULTS=build/results
mkdir -p "$RESULTS"

android_tool() { ls -d "$ANDROID_HOME"/build-tools/*/"$1" | sort -V | tail -1; }

install_maestro() {
  local version=2.1.0 zip=build/maestro.zip
  if [ ! -x ~/.maestro/bin/maestro ]; then
    curl -fsSL --retry 3 -o "$zip" \
      "https://github.com/mobile-dev-inc/maestro/releases/download/cli-$version/maestro.zip"
    shasum -a 256 "$zip"
    unzip -q "$zip" -d ~/ && rm -rf ~/.maestro && mv ~/maestro ~/.maestro
    rm "$zip"
  fi
  export PATH="$HOME/.maestro/bin:$PATH"
}
