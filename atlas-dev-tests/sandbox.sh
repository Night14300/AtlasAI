#!/usr/bin/env bash
# Rebuilds ../atlas-test-sandbox from the current app and tests, then optionally runs one runner there.
#   bash sandbox.sh                rebuild only
#   bash sandbox.sh cal_run.sh     rebuild, then run cal_run.sh inside the sandbox
#   ATLAS_BOX=track bash sandbox.sh track_run.sh   use ../atlas-test-sandbox-track instead, so a long run (like the real-model
#                                  test track) can go on while other tests use the normal sandbox
# Only files git tracks (or could track) are copied, so config.json, data/ and notes/ never enter it.
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
TOP=$(dirname "$HERE")
APP="$TOP/atlas-control-center"
BOX="$TOP/atlas-test-sandbox${ATLAS_BOX:+-$ATLAS_BOX}"
BOX_APP="$BOX/atlas-control-center"
OLD_ROOT="/tmp/claude-0/-home-claude/6d39e9b7-ea27-5798-bb1f-899f70cf5218/scratchpad/"

[[ "$(basename "$BOX")" =~ ^atlas-test-sandbox(-[a-z0-9]+)?$ ]] || { echo "Refusing: unexpected sandbox path $BOX"; exit 1; }
[ -f "$APP/server.js" ] || { echo "Refusing: app not found at $APP"; exit 1; }
git -C "$TOP" rev-parse --git-dir >/dev/null

# Clear the old copy, keeping installed packages so rebuilds stay quick.
mkdir -p "$BOX_APP"
find "$BOX" -mindepth 1 -maxdepth 1 ! -name atlas-control-center ! -name node_modules -exec rm -rf {} +
find "$BOX_APP" -mindepth 1 -maxdepth 1 ! -name node_modules -exec rm -rf {} +

copy_tracked() { # folder, extra tar options for extraction
  local folder=$1; shift
  (cd "$TOP" && git ls-files -co --exclude-standard -z -- "$folder" |
    while IFS= read -r -d '' f; do [ -e "$f" ] && printf '%s\0' "$f"; done |
    tar --null -T - -cf -) | tar -xf - -C "$@"
}
copy_tracked atlas-control-center "$BOX"
copy_tracked atlas-dev-tests "$BOX" --strip-components=1

# The sandbox gets the fake config, never the real one.
mv "$BOX/sandbox.config.json" "$BOX_APP/config.json"
rm -f "$BOX/sandbox.sh"
mkdir -p "$BOX_APP/data"

if ! cmp -s "$APP/package-lock.json" "$BOX_APP/node_modules/.sandbox-lock"; then
  echo "Copying node_modules..."
  rm -rf "$BOX_APP/node_modules"
  cp -r "$APP/node_modules" "$BOX_APP/node_modules"
  cp "$APP/package-lock.json" "$BOX_APP/node_modules/.sandbox-lock"
fi

# Some tests hardcode the folder they were first written in. Point them at the sandbox.
BOX_NODE="$(cygpath -m "$BOX")/"
find "$BOX" -maxdepth 1 -type f -name '*.js' -exec sed -i "s|$OLD_ROOT|$BOX_NODE|g" {} +

# The runners expect "python3". On this PC the working Python is the voice venv (only its standard library is used in fake mode).
PY="${TEST_PYTHON:-$APP/voice/venv/Scripts/python.exe}" # TEST_PYTHON: for a working copy without the voice folder
if [ -x "$PY" ]; then
  PY_NODE=$(cygpath -m "$PY")
  find "$BOX" -maxdepth 1 -type f -name '*.sh' -exec sed -i "s|voicePython:\"python3\"|voicePython:\"$PY_NODE\"|g; s|c.voicePython=\"python3\"|c.voicePython=\"$PY_NODE\"|g" {} +
  mkdir -p "$BOX/bin"
  printf '#!/bin/sh\nexec "%s" "$@"\n' "$PY" > "$BOX/bin/python3"
  chmod +x "$BOX/bin/python3"
  export PATH="$BOX/bin:$PATH"
fi

(cd "$BOX" && node make_fixtures.js)

# Tests never see the real sign-ins of Atlas Hub (Gmail, Docs...), only an empty store of their own.
export ATLAS_HUB_SECRETS_DIR="$(cygpath -m "$BOX")/hub-secrets"; mkdir -p "$BOX/hub-secrets"

echo "Sandbox ready: $BOX"
if [ $# -gt 0 ]; then
  runner=$1; shift
  [ -f "$BOX/$runner" ] || { echo "No such runner: $runner"; exit 1; }
  cd "$BOX"
  rc=0; bash "./$runner" "$@" || rc=$?
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$(cygpath -w "$BOX/cleanup.ps1")" >/dev/null 2>&1 || true
  exit $rc
fi
