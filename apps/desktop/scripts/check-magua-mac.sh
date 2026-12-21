#!/bin/bash
# This check runs on an ephemeral Apple Silicon runner with an empty user profile.
set -euo pipefail
test "$GITHUB_ACTIONS" = true
out="$RUNNER_TEMP/mac-test"
mount="$RUNNER_TEMP/magua-volume"
mkdir "$out" "$mount"
dir="$DSH_DESKTOP_BUILD_ROOT/targets/mac-arm64/unsigned-artifacts"
image=("$dir"/*-mac-arm64-unsigned.dmg)
test "${#image[@]}" = 1
test -s "${image[0]}"
hdiutil verify "${image[0]}"
hdiutil attach -readonly -nobrowse -mountpoint "$mount" "${image[0]}"
trap 'hdiutil detach "$mount" || true' EXIT
app="$mount/Magua.app/Contents"
exe="$app/MacOS/Magua"
test "$(plutil -extract CFBundleIdentifier raw "$app/Info.plist")" = com.maguanovel.desktop.preview
test "$(lipo -archs "$exe")" = arm64
codesign -dv --verbose=2 "$mount/Magua.app" 2>&1 | grep -F 'Signature=adhoc'
ELECTRON_RUN_AS_NODE=1 "$exe" -e '
  const assert = require("node:assert/strict")
  const pkg = require(process.argv[1])
  assert.equal(pkg.maguaProduct, "com.maguanovel.desktop.preview")
  assert.equal(pkg.dshBuildCommit, process.env.GITHUB_SHA)
  assert.equal(pkg.dshBuildDirty, false)
  console.log(pkg.productName, pkg.version, process.arch)
' "$app/Resources/app.asar/package.json"
test ! -e "$HOME/Library/Application Support/Magua Mac Preview/registry"
log="$RUNNER_TEMP/launch.log"
"$exe" > "$log" 2>&1 &
pid=$!
registry="$HOME/Library/Application Support/Magua Mac Preview/registry"
for attempt in {1..60}; do
  if ! kill -0 "$pid" 2>/dev/null; then break; fi
  if test -d "$registry/workspaces/ws-creative" && test -d "$registry/workspaces/ws-novel/library"; then break; fi
  sleep 1
done
sleep 6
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
cp "${image[0]}" "$out/"
cd "$out"
shasum -a 256 *.dmg | tee SHA256SUMS.txt
printf 'Magua Apple Silicon test build\nSource %s\nNo Developer ID or notarization. Ad-hoc app signature only. Use sample data.\n' "$GITHUB_SHA" > BUILD.txt
cat BUILD.txt SHA256SUMS.txt >> "$GITHUB_STEP_SUMMARY"
