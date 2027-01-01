#!/bin/bash
# A device SDK compile check, without a development team, signing or installation.
set -euo pipefail
cd "$(dirname "$0")"
work=$(mktemp -d "${TMPDIR:-/tmp}/magua-device.XXXXXXXX")
echo "Unsigned device build and logs: $work"
xcodebuild -quiet -project Magua.xcodeproj -target Magua -configuration Release -sdk iphoneos \
  CONFIGURATION_BUILD_DIR="$work/device" OBJROOT="$work/obj" SYMROOT="$work/sym" \
  CODE_SIGNING_ALLOWED=NO build
app="$work/device/Magua.app"
test "$(lipo -archs "$app/Magua")" = arm64
test "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' "$app/Info.plist")" = 20029
test ! -e "$app/smoke.js" && test ! -e "$app/lab-client.js" && test ! -e "$app/embedded.mobileprovision" || exit 1
if LC_ALL=C grep -aEq 'fixture-only|MAGUA_LAB_PORT|magua-lab-launch|MAGUA_UPGRADE_STAGE|MAGUA_LAB_TRANSFER|testOrientation' "$app/Magua"; then exit 1; fi
diff -qr web "$app/web"
if [[ -n "${MAGUA_UNSIGNED_OUTPUT:-}" ]]; then
  test ! -e "$MAGUA_UNSIGNED_OUTPUT"
  ditto -c -k --keepParent "$app" "$MAGUA_UNSIGNED_OUTPUT"
fi
echo "Magua 20029 arm64 compiled without signing. Not installable."
