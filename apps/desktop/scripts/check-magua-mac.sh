#!/bin/bash
# Only for an isolated, disposable build runner. Never reuse an author profile.
set -euo pipefail
test "$GITHUB_ACTIONS" = true
test "$GITHUB_REPOSITORY" = DrizzleGig/magua-desktop
test "$(uname -s)" = Darwin
arch="${1:-arm64}"
case "$arch" in
  arm64) cpu=arm64; xcode=26.6 ;;
  x64) cpu=x86_64; xcode=26.3 ;;
  *) exit 2 ;;
esac
test "$(uname -m)" = "$cpu"
test "$(node -p process.arch)" = "$arch"
# Match the packaged-helper syntax before the full workspace build. Xcode 26
# interprets every argument following -verify_arch as an architecture name.
lipo "$(node -p process.execPath)" -verify_arch "$cpu"
test "$(git rev-parse HEAD)" = "$GITHUB_SHA"
check_clean() {
  git status --short
  test -z "$(git status --porcelain)"
}
check_clean
registry="$HOME/Library/Application Support/Magua Mac 2 Preview/registry"
test ! -e "$registry"
test ! -e "$HOME/Library/Application Support/Magua Mac 2 Preview Accounts"
export DSH_DESKTOP_BUILD_ROOT="$PWD/apps/desktop/.desktop-build"
export CSC_IDENTITY_AUTO_DISCOVERY=false
# mktemp on macOS can report /var while validation uses /private/var.
export TMPDIR="$(node -p 'require("node:fs").realpathSync.native(require("node:os").tmpdir())')"
test -d "$TMPDIR"
test "$DEVELOPER_DIR" = "/Applications/Xcode_$xcode.app/Contents/Developer"
tools="$HOME/Library/Developer/Toolchains/swift-6.3.3-RELEASE.xctoolchain"
# One disposable, signed Swift.org toolchain on the Intel runner only.
install_intel_swift() {
  test "$TEST_RUNNER_KIND" = github-hosted
  test "$GITHUB_JOB" = intel
  test ! -e "$tools"
  local pkg="$RUNNER_TEMP/swift-6.3.3.pkg"
  curl --fail --show-error --silent --location --proto '=https' --proto-redir '=https' \
    --retry 2 --connect-timeout 20 --max-time 300 -o "$pkg" \
    'https://download.swift.org/swift-6.3.3-release/xcode/swift-6.3.3-RELEASE/swift-6.3.3-RELEASE-osx.pkg'
  printf '%s  %s\n' 'ee82e57774d6650f94aa06302435d6f44a055b9411698db8ecb85d9a3bcc91d0' "$pkg" | shasum -a 256 -c -
  pkgutil --check-signature "$pkg" > "$RUNNER_TEMP/swift-signer.txt"
  grep -F 'Developer ID Installer: Swift Open Source (V9AUD2URP3)' "$RUNNER_TEMP/swift-signer.txt"
  installer -pkg "$pkg" -target CurrentUserHomeDirectory
  test -d "$tools"
  TOOLCHAINS="$(plutil -extract CFBundleIdentifier raw "$tools/Info.plist")"
  [[ "$TOOLCHAINS" =~ ^[a-zA-Z0-9.-]+$ ]]
  export TOOLCHAINS
  echo "TOOLCHAINS=$TOOLCHAINS" >> "$GITHUB_ENV"
  # Only this job needs the expanded compiler. Discard its verified download.
  unlink "$pkg"
}
check_intel_swift() {
  test -n "$TOOLCHAINS"
  local resolved
  resolved="$(xcrun --find swift)"
  [[ "$resolved" == "$tools/"* ]]
  echo "$resolved"
  xcrun swift --version | grep -F 'Swift version 6.3.3'
}

swift_root=$(node --input-type=module -e 'import {macSwiftJobPath} from "./apps/desktop/scripts/mac-computer-use.ts"; console.log(macSwiftJobPath(process.env.ARCH))')
swift_bin="$swift_root/release/dsh-cua-native"
gate="$swift_root.magua"
phase="${2:?verification phase required}"
# A clean checkout and a fresh runner-local stamp are required at each boundary.
case "$phase" in
  swift) previous='' ;;
  prepare) previous=swift ;;
  native) previous=prepare ;;
  recovery) previous=native ;;
  build) previous=recovery ;;
  mounted) previous=build ;;
  *) exit 2 ;;
esac
if [[ -n "$previous" ]]; then
  test "$(cat "$gate")" = "$previous"
  if [[ "$arch" = x64 ]]; then check_intel_swift; fi
  shasum -a 256 -c "$gate.sha256"
fi
case "$phase" in
swift)
  test ! -e "$swift_root"
  test ! -e "$gate"
  uname -m
  sw_vers
  df -h .
  xcodebuild -version
  xcrun swift --version
  xcrun --sdk macosx --show-sdk-version
  test "$(xcodebuild -version | head -1)" = "Xcode $xcode"
  python3 -I -B apps/desktop/tests/mac-ci-swift.py
  mkdir -m 700 "$swift_root"
  # Confirm the runner can complete a real Dock transition before compiling Swift.
  xcrun clang -fobjc-arc -fblocks -framework Cocoa -framework Metal -framework CoreGraphics \
    apps/desktop/tests/mac-ci-window.m -o "$swift_root/window-check"
  if ! "$swift_root/window-check"; then
    echo '::error::Native AppKit window notifications unavailable on this runner'
    exit 3
  fi
  echo 'MAC_APPKIT_WINDOW_OK'
  if [[ "$arch" = x64 ]]; then
    install_intel_swift
    check_intel_swift
    echo 'MAC_INTEL_SWIFT_VERIFIED'
  fi
  xcrun python3 packages/computer-use/cua-macos/native/build_app.py \
    --arch "$cpu" --scratch-path "$swift_root" --swift-only
  test -x "$swift_bin"
  lipo "$swift_bin" -verify_arch "$cpu"
  shasum -a 256 "$swift_bin" > "$gate.sha256"
  echo 'MAC_SWIFT_RELEASE_PREFLIGHT_OK'
  ;;
prepare)
echo "Verifying the workspace sandbox and generated chat code"
node apps/desktop/scripts/probe-mac-workspace.mjs
node apps/companion/stage-desktop-chat.mjs
git diff --exit-code --stat -- apps/desktop/resources/companion
  ;;
native)
echo "Checking Electron Keychain persistence across fresh processes"
node apps/desktop/tests/mac-keychain-runner.mjs
node apps/desktop/tests/mac-index-crash.mjs
node apps/desktop/tests/mac-novel-keychain.mjs
  ;;
recovery)
node --import tsx --test --test-concurrency=1 apps/desktop/tests/mac-ci.test.mjs apps/desktop/tests/mac-device.test.mjs apps/desktop/tests/mac-package.test.mjs \
  apps/desktop/tests/mac-profile-recovery.test.mjs apps/desktop/tests/mac-vault-reopen.test.mjs \
  apps/companion/agent-usage.test.mjs apps/companion/knowledge.test.mjs \
  apps/companion/account/compatibility.test.mjs apps/companion/relationship.test.mjs apps/companion/natural.test.mjs \
  apps/companion/account/recovery.test.mjs apps/desktop/tests/windows-book-sync.test.mjs apps/desktop/tests/windows-chat-sync.test.mjs
# The navigation test in this file runs only on Windows.
node --test --test-concurrency=1 apps/companion/account/chapters.test.mjs apps/companion/account/transfer.test.mjs apps/companion/account/pages.test.mjs
node --import tsx apps/desktop/tests/mac-continuity.mts
node --import tsx apps/desktop/tests/mac-snapshots.mts
node --import tsx apps/desktop/tests/mac-page-recovery.mjs
# Exercise the POSIX lock, link and native helper cases that Windows skips.
pnpm exec vitest run --maxWorkers=1 --testTimeout=90000 --hookTimeout=90000 \
  apps/desktop/tests/macos-notarization-proxy.spec.ts apps/desktop/tests/macos-runtime.spec.ts \
  apps/desktop/tests/installer-packaging.spec.ts apps/desktop/tests/keyboard.spec.ts \
  apps/desktop/tests/preload-menu.client.spec.ts apps/desktop/tests/desktop-upload-plan.spec.ts \
  packages/magua/ui/tests/macSyncIndex.client.spec.ts packages/magua/ui/tests/desktopAccount.client.spec.tsx \
  packages/magua/ui/tests/windowsSegmentedPanels.client.spec.tsx packages/magua/api-novel/tests/draft-review-stream.spec.ts \
  packages/magua/novel-core/tests/storage-retry.spec.ts packages/magua/novel-core/tests/search-corpus.spec.ts \
  packages/magua/ui/tests/windowsChapterHistory.client.spec.ts packages/magua/ui/tests/windowsChapterPosition.client.spec.ts packages/magua/ui/tests/windowsChapterView.client.spec.ts \
  apps/desktop/tests/workspace-read-fence.spec.ts packages/magua/ui/tests/desktopBookTextSearch.client.spec.tsx \
  packages/magua/ui/tests/windowsSyncIndex.client.spec.ts packages/magua/ui/tests/windowsBookSync.client.spec.tsx \
  apps/desktop/tests/preload-app.spec.ts apps/desktop/tests/desktop-package-environment.spec.ts
echo "MAC_NATIVE_AND_RECOVERY_OK $arch $GITHUB_SHA" | tee -a "$GITHUB_STEP_SUMMARY"
  ;;
build)
  # SwiftPM must re-evaluate its graph. The scratch directory never crosses jobs.
  previous_stamp=$(stat -f '%i:%m' "$swift_bin")
  MAGUA_MAC_RECHECK_SWIFT=1 pnpm run "package:desktop:mac:$arch:unsigned" 2>&1 |
    sed -E 's/([?&]token=)[^&[:space:]#]*/\1[redacted]/g'
  test -f "$swift_root/magua-rechecked"
  if [[ "$previous_stamp" = "$(stat -f '%i:%m' "$swift_bin")" ]]; then
    echo 'MAC_SWIFT_INCREMENTAL_BINARY_UNCHANGED'
  else
    echo 'MAC_SWIFT_RELINKED'
  fi
  # SwiftPM may have legitimately relinked the binary during its second check.
  shasum -a 256 "$swift_bin" > "$gate.sha256"
  ;;
mounted)
version=$(node -p 'require("./apps/desktop/package.json").version')
output="$DSH_DESKTOP_BUILD_ROOT/targets/mac-$arch/unsigned-artifacts"
image="$output/magua-$version-mac-$arch-unsigned.dmg"
test -s "$image"
hdiutil verify "$image"
mount=$(mktemp -d "$RUNNER_TEMP/magua-volume.XXXXXX")
hdiutil attach -readonly -nobrowse -mountpoint "$mount" "$image"
# Electron helpers can keep the volume busy briefly after the main process exits.
detach_image() {
  local result="$1" delay
  trap - EXIT
  for delay in 0 1 2 4 8; do
    sleep "$delay"
    if hdiutil detach "$mount"; then exit "$result"; fi
  done
  echo "::error::Test image remained busy after application shutdown"
  if [[ "$result" == 0 ]]; then result=1; fi
  exit "$result"
}
trap 'detach_image "$?"' EXIT
app="$mount/Magua.app/Contents"
exe="$app/MacOS/Magua"
resources="$app/Resources"
test "$(plutil -extract CFBundleIdentifier raw "$app/Info.plist")" = com.maguanovel.desktop.preview
test "$(lipo "$exe" -archs)" = "$cpu"
codesign --verify --deep --strict "$mount/Magua.app"
codesign -dv --verbose=2 "$mount/Magua.app" 2>&1 | grep -F 'Signature=adhoc'
test ! -f "$resources/app-update.yml"
for path in account/windows-books.mjs friends/growth.mjs friends/library.mjs web/index.html web/windows-input.js account/session.mjs account/sync.mjs account/chapters.mjs account/transfer.mjs account/client.mjs account/projection.mjs friends/natural.mjs friends/persona.mjs friends/recovery.mjs mac-credentials.mjs device-files.mjs host.mjs preload.cjs web/app.js web/friends.js web/friends.css; do
  cmp "apps/desktop/resources/companion/$path" "$resources/companion/$path"
done
echo 'MAC_PACKAGED_COMPANION_BYTES_OK'
ELECTRON_RUN_AS_NODE=1 "$exe" -e '
  const assert = require("node:assert/strict")
  const pkg = require(process.argv[1])
  const expected = require(process.cwd()+"/apps/desktop/package.json")
  assert.equal(pkg.maguaProduct, "com.maguanovel.desktop.preview")
  assert.equal(pkg.version,expected.version)
  assert.equal(pkg.maguaRuntimeVersion,expected.maguaRuntimeVersion)
  assert.equal(pkg.dshBuildCommit,process.env.GITHUB_SHA)
  assert.equal(pkg.dshBuildDirty,false)
' "$resources/app.asar/package.json"
helper="$resources/app.asar.unpacked/dsh/node_modules/@deepseek-ai/dsh-cua-macos/native/bin/darwin-$arch"
generation=$(plutil -extract bundle raw "$helper/current.json")
[[ "$generation" =~ ^[a-f0-9]{64}$ ]]
helperApp="$helper/$generation/DSH Computer Use.app"
codesign --verify --strict --deep "$helperApp"
lipo "$helperApp/Contents/MacOS/dsh-cua-native" -verify_arch "$cpu"
lipo "$helperApp/Contents/Helpers/dsh-app-cast-helper" -verify_arch "$cpu"
echo "Opening the packaged desktop from the read-only image"
node apps/desktop/tests/mac-mounted-smoke.mjs "$exe" "$registry"
node apps/desktop/tests/mac-mounted-smoke.mjs "$exe" "$registry" reopen
# Reopen the verified copy with the same disposable registry, outside /Applications.
copy="$RUNNER_TEMP/Magua.app"
test ! -e "$copy"
ditto "$mount/Magua.app" "$copy"
codesign --verify --strict --deep "$copy"
node apps/desktop/tests/mac-mounted-smoke.mjs "$copy/Contents/MacOS/Magua" "$registry" copy
dest="$RUNNER_TEMP/mac-test"
mkdir "$dest"
(cd "$output" && shasum -a 256 "$(basename "$image")") | tee "$dest/SHA256SUMS.txt"
printf 'Magua %s %s\nSource %s\nTest only. Ad-hoc signature, no Developer ID or notarization.\n' "$version" "$arch" "$GITHUB_SHA" > "$dest/BUILD.txt"
cat "$dest/BUILD.txt" "$dest/SHA256SUMS.txt" >> "$GITHUB_STEP_SUMMARY"
  ;;
*) exit 2 ;;
esac
check_clean
printf '%s\n' "$phase" > "$gate"
