#!/bin/bash
# Both command-line artifacts use the same resources and App Intents as the editable project.
set -euo pipefail
out=$(mkdir -p "${1:?Output directory required}" && cd "$1" && pwd)
cd "$(dirname "$0")"
work=$(mktemp -d "${TMPDIR:-/tmp}/magua-build.XXXXXXXX")
python3 prepare_device.py "$work/phone"
cd "$work/phone"
build() {
  local sdk="$1" label="$2" dir="$work/$1"
  local zip="$out/Magua-iPhone-20013-$label.zip"
  test ! -e "$zip"
  xcodebuild -quiet -project Magua.xcodeproj -target Magua -configuration Release -sdk "$sdk" \
    CONFIGURATION_BUILD_DIR="$dir" OBJROOT="$dir/obj" SYMROOT="$dir/sym" \
    ARCHS=arm64 CODE_SIGNING_ALLOWED=NO build
  local app="$dir/Magua.app"
  test "$(lipo -archs "$app/Magua")" = arm64
  test ! -e "$app/smoke.js"
  test ! -e "$app/lab-client.js"
  diff -qr web "$app/web"
  if [[ "$sdk" = iphonesimulator ]]; then codesign --force --sign - "$app"; fi
  ditto -c -k --keepParent "$app" "$zip"
}
build iphonesimulator simulator-arm64
build iphoneos device-unsigned
(cd "$out" && shasum -a 256 Magua-iPhone-20013-*.zip > SHA256SUMS.txt)
