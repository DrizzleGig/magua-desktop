#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
out=${1:?Output directory required}
mkdir -p "$out"
build() {
  local sdk="$1" target="$2" dir="$3" app="$3/Magua.app"
  shift 3
  mkdir -p "$app"
  cp Info.plist "$app/"
  cp -R ../apple-web "$app/web"
  sips -z 120 120 ../../desktop/resources/icon-macos.png --out "$app/Icon@2x.png" >/dev/null
  sips -z 180 180 ../../desktop/resources/icon-macos.png --out "$app/Icon@3x.png" >/dev/null
  xcrun --sdk "$sdk" swiftc -swift-version 5 -parse-as-library -sdk "$(xcrun --sdk "$sdk" --show-sdk-path)" \
    -target "$target" "$@" Magua.swift -o "$app/Magua"
  test "$(lipo -archs "$app/Magua")" = arm64
  if [[ "$sdk" = iphonesimulator ]]; then
    if [[ "$dir" = "$RUNNER_TEMP/verify" ]]; then cp smoke.js "$app/"; fi
    codesign --force --sign - "$app"
  fi
}
build iphonesimulator arm64-apple-ios16.0-simulator "$RUNNER_TEMP/simulator"
build iphoneos arm64-apple-ios16.0 "$RUNNER_TEMP/device"
ditto -c -k --keepParent "$RUNNER_TEMP/simulator/Magua.app" "$out/Magua-2.0.0-alpha.2-iPhone-simulator-arm64.zip"
ditto -c -k --keepParent "$RUNNER_TEMP/device/Magua.app" "$out/Magua-2.0.0-alpha.2-iPhone-device-unsigned.zip"
(cd "$out" && shasum -a 256 *.zip > SHA256SUMS.txt)
echo "$GITHUB_SHA" > "$out/SOURCE.txt"
build iphonesimulator arm64-apple-ios16.0-simulator "$RUNNER_TEMP/verify" -D MAGUA_SMOKE
