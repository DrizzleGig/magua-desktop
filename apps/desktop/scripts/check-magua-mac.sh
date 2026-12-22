#!/bin/bash
# Mount the exact, already hashed and uploaded DMG in a fresh account.
set -euo pipefail
test "$GITHUB_ACTIONS" = true
mount="$RUNNER_TEMP/magua-volume"
mkdir "$mount"
image=("$RUNNER_TEMP/mac-test/"*.dmg)
hdiutil attach -readonly -nobrowse -mountpoint "$mount" "${image[0]}"
trap 'hdiutil detach "$mount" || true' EXIT
app="$mount/Magua.app/Contents"
exe="$app/MacOS/Magua"
test "$(plutil -extract CFBundleIdentifier raw "$app/Info.plist")" = com.maguanovel.desktop.preview
test "$(lipo -archs "$exe")" = "${1:-arm64}"
codesign -dv --verbose=2 "$mount/Magua.app" 2>&1 | grep -F 'Signature=adhoc'
ELECTRON_RUN_AS_NODE=1 "$exe" -e '
  const assert = require("node:assert/strict")
  const pkg = require(process.argv[1])
  assert.equal(pkg.maguaProduct, "com.maguanovel.desktop.preview")
  assert.equal(pkg.dshBuildCommit, process.env.GITHUB_SHA)
  assert.equal(pkg.dshBuildDirty, false)
  console.log(pkg.productName, pkg.version, process.arch)
' "$app/Resources/app.asar/package.json"
test ! -e "$HOME/Library/Application Support/Magua Mac 2 Preview/registry"
log="$RUNNER_TEMP/launch.log"
MAGUA_PANEL_SMOKE=1 "$exe" > "$log" 2>&1 &
pid=$!
registry="$HOME/Library/Application Support/Magua Mac 2 Preview/registry"
for attempt in {1..60}; do
  if ! kill -0 "$pid" 2>/dev/null; then break; fi
  if test -d "$registry/workspaces/ws-creative" && test -d "$registry/workspaces/ws-novel/library"; then break; fi
  sleep 1
done
sleep 6
if ! grep -Fq 'MAGUA_PANEL_OK' "$log"; then
  grep -Ei 'Error|failed|companion' "$log" | tail -15 || true
  exit 1
fi
if ! kill -0 "$pid" || ! test -d "$registry/workspaces/ws-novel/library"; then
  grep -Ei "error|failed|workspace|fatal" "$log" | sed -E 's/(token|key)=[^ &]+/REDACTED/g' | tail -20 || true
  exit 1
fi
for mode in novel fanfic roleplay creative; do test -d "$registry/workspaces/ws-$mode"; done
if grep -Eiq 'fatal error|uncaught exception|error in main process|failed to start host' "$log"; then
  echo "Startup reported a failure"
  exit 1
fi
kill -TERM "$pid"
for i in {1..15}; do
  if ! kill -0 "$pid" 2>/dev/null; then break; fi
  sleep 1
done
if kill -0 "$pid" 2>/dev/null; then kill -KILL "$pid"; fi
wait "$pid" || true
