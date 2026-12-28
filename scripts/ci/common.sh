# Shared by the CI scripts. Source it from the repository root.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
export EXPO_NO_TELEMETRY=1 MAESTRO_CLI_NO_ANALYTICS=1 MAESTRO_DISABLE_UPDATE_CHECK=true MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED=true
APP_ID=com.solodevabu.screenshotorganizer
RESULTS=build/results
mkdir -p "$RESULTS"

android_tool() { ls -d "$ANDROID_HOME"/build-tools/*/"$1" | sort -V | tail -1; }

# Runs Gradle, and tries once more if a download failed. Other failures are final.
gradle() {
  local log
  log=$(mktemp)
  ./gradlew "$@" --no-daemon --console=plain 2>&1 | tee "$log" && return
  grep -qiE 'could not (resolve|get|download)' "$log" || return 1
  echo "A download failed. Trying again in 30 seconds."
  sleep 30
  ./gradlew "$@" --no-daemon --console=plain
}

install_maestro() {
  local version=2.14.0 zip=build/maestro.zip
  local sha256=8ec4d45b57d8fe1cabac5063fba93fe8badd1b0768a01918be2c192b28b96500
  if [ ! -x ~/.maestro/bin/maestro ]; then
    curl -fsSL --retry 3 -o "$zip" \
      "https://github.com/mobile-dev-inc/maestro/releases/download/cli-$version/maestro.zip"
    echo "$sha256  $zip" | shasum -a 256 -c -
    unzip -q "$zip" -d ~/ && rm -rf ~/.maestro && mv ~/maestro ~/.maestro
    rm "$zip"
  fi
  export PATH="$HOME/.maestro/bin:$PATH"
}

# Puts screenshots into the log as text, for tools that can read logs but not download files.
log_images() {
  local file
  find "$RESULTS" -name '*.png' | sort | while read -r file; do
    echo "::group::image $(basename "$file")"
    base64 < "$file" | tr -d '\n' | fold -w 4000
    echo
    echo "::endgroup::"
  done
}
