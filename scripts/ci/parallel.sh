#!/usr/bin/env bash
# Runs each argument as a command, all at once, and shows the output of each in one piece.
set -uo pipefail
logs=$(mktemp -d)
pids=()
for i in $(seq 1 $#); do
  bash -c "${!i}" > "$logs/$i" 2>&1 &
  pids+=($!)
done
failed=0
for i in $(seq 1 $#); do
  if wait "${pids[$((i - 1))]}"; then status=passed; else status=FAILED; failed=1; fi
  echo "::group::$status: ${!i}"
  cat "$logs/$i"
  echo "::endgroup::"
  [ "$status" = passed ] || echo "::error::${!i} failed"
done
exit $failed
