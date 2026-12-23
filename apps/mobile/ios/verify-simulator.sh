#!/bin/bash
# Build from the exported source project and run only on a newly created simulator.
set -euo pipefail
cd "$(dirname "$0")"
work=$(mktemp -d "${TMPDIR:-/tmp}/magua-iphone.XXXXXXXX")
echo "Logs and test build: $work"
plutil -lint Info.plist Magua.xcodeproj/project.pbxproj
xcodebuild -quiet -project Magua.xcodeproj -target Magua -configuration Debug -sdk iphonesimulator \
  CONFIGURATION_BUILD_DIR="$work/build" OBJROOT="$work/obj" SYMROOT="$work/sym" \
  ARCHS="$(uname -m)" SWIFT_ACTIVE_COMPILATION_CONDITIONS=MAGUA_SMOKE CODE_SIGNING_ALLOWED=NO build
app="$work/build/Magua.app"
test -f "$app/web/index.html"
test ! -e "$app/smoke.js"
cp smoke.js "$app/"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
bundle=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Info.plist")
runtime=$(xcrun simctl list runtimes available -j | python3 -c '
import json,sys
r=[i for i in json.load(sys.stdin)["runtimes"] if ".iOS-" in i["identifier"] and i["isAvailable"] and int(i["version"].split(".")[0])>=16]
print(max(r,key=lambda i:tuple(map(int,i["version"].split("."))))["identifier"])')
phone=$(xcrun simctl list devices available -j | python3 -c '
import json,sys
d=[i for i in json.load(sys.stdin)["devices"].get(sys.argv[1],[]) if i["name"].startswith("iPhone") and i.get("deviceTypeIdentifier")]
print(d[0]["deviceTypeIdentifier"] if d else "com.apple.CoreSimulator.SimDeviceType.iPhone-14")' "$runtime")
device=$(xcrun simctl create "Magua Test $$" "$phone" "$runtime")
[[ "$device" =~ ^[A-Fa-f0-9-]{36}$ ]] || exit 1
cleanup() {
  xcrun simctl shutdown "$device" >/dev/null 2>&1 || true
  xcrun simctl delete "$device"
}
trap cleanup EXIT
xcrun simctl boot "$device"
xcrun simctl bootstatus "$device" -b
xcrun simctl install "$device" "$app"
home=$(xcrun simctl get_app_container "$device" "$bundle" data)
for expected in saved reopened; do
  xcrun simctl launch "$device" "$bundle"
  echo "Testing $expected"
  for attempt in {1..100}; do
    if [[ "$(cat "$home/tmp/result.txt" 2>/dev/null || true)" == "$expected" ]]; then break; fi
    if grep -Eq '^(failed|[a-z-]*mismatch|[a-z-]*missing)$' "$home/tmp/result.txt" 2>/dev/null; then break; fi
    sleep 1
  done
  xcrun simctl io "$device" screenshot "$work/$expected.png"
  if ! grep -qx "$expected" "$home/tmp/result.txt"; then
    grep -E '^[a-z-]{1,50}$' "$home/tmp/result.txt" || true
    for stage in home settings style tools pace chat writing relaunch; do
      if test -s "$home/tmp/$stage.png"; then echo "Finished $stage"; fi
    done
    exit 1
  fi
  xcrun simctl terminate "$device" "$bundle"
  echo "Magua: $expected"
done

if [[ -n "${MAGUA_SCREENS:-}" ]]; then
  mkdir -p "$MAGUA_SCREENS"
  for name in home settings style tools pace chat writing relaunch; do
    test -s "$home/tmp/$name.png"
    cp "$home/tmp/$name.png" "$MAGUA_SCREENS/$name.png"
  done
  cp "$work/saved.png" "$work/reopened.png" "$MAGUA_SCREENS/"
fi
