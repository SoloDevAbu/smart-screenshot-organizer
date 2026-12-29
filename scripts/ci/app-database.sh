# Reads and changes the app's database on the emulator, as root. Source it after emulator.sh.
files="/data/data/$APP_ID/files/SQLite"

fail() { echo "::error::$1"; exit 1; }

become_root() {
  # Android restarts its side of the connection for this. Right after the start of the emulator the
  # connection can also be closed for a moment, so this asks again.
  for _ in $(seq 30); do
    adb root > /dev/null 2>&1 || true
    if [ "$(adb shell id -u 2> /dev/null)" = 0 ]; then return; fi
    sleep 1
  done
  fail 'The emulator does not allow root'
}

# The database is copied first: the emulator has no reliable sqlite3 of its own. The one in the
# Android tools cannot search text, so the path is written out.
query() {
  rm -rf build/app-db && mkdir -p build/app-db
  adb pull "$files/." build/app-db > /dev/null 2>&1 || true
  /usr/bin/sqlite3 build/app-db/organizer.db "$1" 2> /dev/null || true
}

# Puts the copy back that `query` changed. The app must not be running.
put_database() {
  adb push build/app-db/organizer.db "$files/organizer.db" > /dev/null
  adb shell rm -f "$files/organizer.db-wal" "$files/organizer.db-shm"
}
