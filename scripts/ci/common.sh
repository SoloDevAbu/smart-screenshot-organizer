# Shared by the CI scripts. Source it from the repository root.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
export EXPO_NO_TELEMETRY=1 MAESTRO_CLI_NO_ANALYTICS=1 MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED=true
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

# Name and content of every image that the bundler put into a folder of Android resources.
list_images() { (cd "$1" && find . -type f ! -name keep.xml -exec shasum -a 256 {} + | LC_ALL=C sort -k 2); }

install_maestro() {
  local version=2.1.0 zip=build/maestro.zip
  local sha256=973c34d5dfeb5e746cebf128df8a8003ff471b6146b23cbbac41c9aa36df1066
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

# Gives the test screenshots the date in their name. Git does not keep file dates, and phones use
# them for images that say nothing else about when they were taken.
date_test_images() {
  local file stamp
  for file in .maestro/media/Screenshot_*.png; do
    stamp=${file##*Screenshot_}
    stamp=${stamp%.png}
    touch -t "${stamp:0:8}${stamp:9:4}.${stamp:13:2}" "$file"
  done
}
