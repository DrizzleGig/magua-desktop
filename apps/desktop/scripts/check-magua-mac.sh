#!/bin/bash
# Only for an isolated, disposable build runner. Never reuse an author profile.
set -euo pipefail
test "$GITHUB_ACTIONS" = true
test "$GITHUB_REPOSITORY" = DrizzleGig/magua-desktop
test "$(uname -s)" = Darwin
arch="${1:-arm64}"
case "$arch" in
  arm64) cpu=arm64 ;;
  x64) cpu=x86_64 ;;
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
case "${2:?verification phase required}" in
prepare)
echo "Verifying the workspace sandbox and generated chat code"
node apps/desktop/scripts/probe-mac-workspace.mjs
node apps/companion/stage-desktop-chat.mjs
git diff --exit-code --stat -- apps/desktop/resources/companion
check_clean
  ;;
native)
echo "Checking Electron Keychain persistence across fresh processes"
node apps/desktop/tests/mac-keychain-runner.mjs
node apps/desktop/tests/mac-index-crash.mjs
check_clean
  ;;
build)
pnpm run "package:desktop:mac:$arch:unsigned"
check_clean
  ;;
recovery)
node --import tsx --test --test-concurrency=1 apps/desktop/tests/mac-device.test.mjs apps/desktop/tests/mac-package.test.mjs \
  apps/desktop/tests/mac-profile-recovery.test.mjs apps/desktop/tests/mac-vault-reopen.test.mjs \
  apps/companion/agent-usage.test.mjs apps/companion/knowledge.test.mjs \
  apps/companion/account/compatibility.test.mjs apps/companion/relationship.test.mjs apps/companion/natural.test.mjs \
  apps/companion/account/recovery.test.mjs apps/desktop/tests/windows-book-sync.test.mjs apps/desktop/tests/windows-chat-sync.test.mjs
node --import tsx apps/desktop/tests/mac-continuity.mts
node --import tsx apps/desktop/tests/mac-snapshots.mts
# A macOS temporary directory can be under /var while the filesystem reports
# /private/var. Build fixture manifests from the same physical path as the host.
suite_tmp=$(node -p 'require("node:fs").realpathSync.native(require("node:os").tmpdir())')
test -d "$suite_tmp"
# Exercise the POSIX lock, link and native helper cases that Windows skips.
TMPDIR="$suite_tmp" pnpm exec vitest run --maxWorkers=1 --testTimeout=90000 --hookTimeout=90000 \
  apps/desktop/tests/macos-notarization-proxy.spec.ts apps/desktop/tests/macos-runtime.spec.ts \
  apps/desktop/tests/installer-packaging.spec.ts apps/desktop/tests/keyboard.spec.ts \
  apps/desktop/tests/preload-menu.client.spec.ts apps/desktop/tests/desktop-upload-plan.spec.ts \
  packages/magua/ui/tests/macSyncIndex.client.spec.ts packages/magua/ui/tests/desktopAccount.client.spec.tsx \
  apps/desktop/tests/workspace-read-fence.spec.ts packages/magua/ui/tests/desktopBookTextSearch.client.spec.tsx \
  packages/magua/ui/tests/windowsSyncIndex.client.spec.ts packages/magua/ui/tests/windowsBookSync.client.spec.tsx \
  apps/desktop/tests/preload-app.spec.ts apps/desktop/tests/desktop-package-environment.spec.ts
check_clean
  ;;
mounted)
version=$(node -p 'require("./apps/desktop/package.json").version')
output="$DSH_DESKTOP_BUILD_ROOT/targets/mac-$arch/unsigned-artifacts"
image="$output/magua-$version-mac-$arch-unsigned.dmg"
test -s "$image"
hdiutil verify "$image"
mount=$(mktemp -d "$RUNNER_TEMP/magua-volume.XXXXXX")
hdiutil attach -readonly -nobrowse -mountpoint "$mount" "$image"
trap 'hdiutil detach "$mount"' EXIT
app="$mount/Magua.app/Contents"
exe="$app/MacOS/Magua"
resources="$app/Resources"
test "$(plutil -extract CFBundleIdentifier raw "$app/Info.plist")" = com.maguanovel.desktop.preview
test "$(lipo "$exe" -archs)" = "$cpu"
codesign --verify --deep --strict "$mount/Magua.app"
codesign -dv --verbose=2 "$mount/Magua.app" 2>&1 | grep -F 'Signature=adhoc'
test ! -f "$resources/app-update.yml"
for path in account/windows-books.mjs friends/growth.mjs friends/library.mjs web/index.html web/windows-input.js account/session.mjs account/sync.mjs account/client.mjs account/projection.mjs friends/natural.mjs friends/persona.mjs friends/recovery.mjs mac-credentials.mjs device-files.mjs host.mjs preload.cjs web/app.js web/friends.js web/friends.css; do
  cmp "apps/desktop/resources/companion/$path" "$resources/companion/$path"
done
echo 'MAC_08A_PACKAGED_COMPANION_BYTES_OK'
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
# Check copying without writing to /Applications or launching a previous installation.
copy="$RUNNER_TEMP/Magua.app"
test ! -e "$copy"
ditto "$mount/Magua.app" "$copy"
codesign --verify --strict --deep "$copy"
dest="$RUNNER_TEMP/mac-test"
mkdir "$dest"
(cd "$output" && shasum -a 256 "$(basename "$image")") | tee "$dest/SHA256SUMS.txt"
printf 'Magua %s %s\nSource %s\nTest only. Ad-hoc signature, no Developer ID or notarization.\n' "$version" "$arch" "$GITHUB_SHA" > "$dest/BUILD.txt"
cat "$dest/BUILD.txt" "$dest/SHA256SUMS.txt" >> "$GITHUB_STEP_SUMMARY"
  ;;
*) exit 2 ;;
esac
