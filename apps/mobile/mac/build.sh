#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
out=${1:?missing destination}
root="$RUNNER_TEMP/magua-image"
app="$root/Magua Alpha.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" "$out"
cp -R ../apple-web "$app/Contents/Resources/web"
cp Info.plist "$app/Contents/"
mkdir "$RUNNER_TEMP/Magua.iconset"
for i in 16 32 128 256 512; do
  for scale in 1 2; do
    name="icon_${i}x${i}"
    if [[ "$scale" == 2 ]]; then name="${name}@2x"; fi
    sips -z $((i*scale)) $((i*scale)) ../../desktop/resources/icon-macos.png --out "$RUNNER_TEMP/Magua.iconset/$name.png" >/dev/null
  done
done
iconutil --convert icns "$RUNNER_TEMP/Magua.iconset" -o "$app/Contents/Resources/Magua.icns"
build(){
  xcrun --sdk macosx swiftc -swift-version 5 -parse-as-library -target arm64-apple-macos13.0 "$@" Magua.swift -o "$app/Contents/MacOS/Magua"
  codesign --force --sign - "$app"
  codesign --verify --strict --deep "$app"
}
test "$(uname -m)" = arm64
cp ../ios/smoke.js "$app/Contents/Resources/"
build -D MAGUA_SMOKE
for expect in saved reopened; do
  "$app/Contents/MacOS/Magua" &
  pid=$!
  result="$(getconf DARWIN_USER_TEMP_DIR)/result.txt"
  for n in {1..45}; do
    if [[ "$(cat "$result" 2>/dev/null || true)" == "$expect" ]]; then break; fi
    sleep 1
  done
  cat "$result"
  test "$(cat "$result")" = "$expect"
  kill "$pid"
  wait "$pid" || true
done
rm "$app/Contents/Resources/smoke.js"
build
ln -s /Applications "$root/Applications"
dmg="$out/Magua-2.0.0-alpha.2-Mac-arm64.dmg"
hdiutil create -srcfolder "$root" -volname "Magua 2.0" -format UDZO "$dmg"
hdiutil verify "$dmg"
mkdir "$RUNNER_TEMP/mounted"
hdiutil attach -nobrowse -readonly -mountpoint "$RUNNER_TEMP/mounted" "$dmg"
bin="$RUNNER_TEMP/mounted/Magua Alpha.app"
codesign --verify --deep --strict "$bin"
test "$(lipo -archs "$bin/Contents/MacOS/Magua")" = arm64
test ! -f "$bin/Contents/Resources/smoke.js"
"$bin/Contents/MacOS/Magua" &
pid=$!
sleep 5
kill -0 "$pid"
kill "$pid"
wait "$pid" || true
hdiutil detach "$RUNNER_TEMP/mounted"
(cd "$out" && shasum -a 256 *.dmg > SHA256SUMS.txt)
echo "$GITHUB_SHA" > "$out/SOURCE.txt"
