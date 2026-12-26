#!/bin/bash
# Build from the exported source project and run only on a newly created simulator.
set -euo pipefail
upgrade=
if [[ ${1:-} == --upgrade ]]; then
  [[ $# == 2 && -d "$2/Magua.xcodeproj" ]] || exit 2
  upgrade=$(cd "$2" && pwd -P)
  shift 2
fi
cd "$(dirname "$0")"
here=$(pwd -P)
work=$(mktemp -d "${TMPDIR:-/tmp}/magua-iphone.XXXXXXXX")
echo "Logs and test build: $work"
plutil -lint Info.plist Magua.xcodeproj/project.pbxproj
# In CI, overlap a clean boot with the two builds. Local use stays one command.
phase=all
lab=0
flags=MAGUA_SMOKE
if [[ -n "$upgrade" ]]; then
  [[ "$upgrade" != "$here" && -f "$here/upgrade-smoke.js" ]]
  origin=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' "$upgrade/Info.plist")
  [[ "$origin" == 20010 || "$origin" == 20012 ]]
  # No build products or derived project data in the retained original.
  ditto "$upgrade" "$work/old-source"
  mkdir "$work/old-build"
fi
if [[ ${1:-} == --sync ]]; then
  lab=1
  flags="MAGUA_SMOKE MAGUA_SYNC_LAB"
  shift
fi
if [[ $# -ne 0 ]]; then
  [[ $# == 1 && "${GITHUB_ACTIONS:-}" == true && -n "${GITHUB_ENV:-}" ]] || exit 2
  phase=$1
fi
if [[ "$lab" == 1 && ( "$phase" == all || "$phase" == verify ) ]]; then
  MAGUA_LAB_FILE="$work/account.sqlite" node --input-type=module -e '
    import {service} from "./lab/server.mjs"
    const server=service(process.env.MAGUA_LAB_FILE,{signup:true,large:true,pages:true})
    server.listen(0,"127.0.0.1",()=>console.log(server.address().port))
  ' > "$work/port" &
  lab_pid=$!
  stop_lab() { kill "$lab_pid" 2>/dev/null || true; wait "$lab_pid" 2>/dev/null || true; }
  trap stop_lab EXIT
  for n in {1..100}; do
    if [[ -s "$work/port" ]]; then break; fi
    sleep .1
  done
  port=$(cat "$work/port")
  [[ "$port" =~ ^[0-9]{4,5}$ ]]
  export SIMCTL_CHILD_MAGUA_LAB_PORT="$port"
fi
start_phone() {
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
    local status=$?
    if [[ -n "${lab_pid:-}" ]]; then stop_lab; fi
    xcrun simctl shutdown "$device" >/dev/null 2>&1 || true
    if [[ -n "$upgrade" && $status != 0 ]]; then
      echo "Upgrade failed. Retained isolated simulator $device for investigation."
      return
    fi
    xcrun simctl delete "$device"
  }
  trap cleanup EXIT
  echo "Starting $phone, $runtime"
  xcrun simctl boot "$device"
}
compile_app() {
  # Only the isolated simulator receives this app's local Keychain access group.
  # Let Xcode embed the simulator entitlements. No profile or developer account.
  local group=com.maguanovel.mobile.preview2
  plutil -create xml1 "$work/Simulator.entitlements"
  plutil -insert application-identifier -string "$group" "$work/Simulator.entitlements"
  plutil -insert keychain-access-groups -json "[\"$group\"]" "$work/Simulator.entitlements"
  xcodebuild -quiet -project Magua.xcodeproj -target Magua -configuration Debug -sdk iphonesimulator \
    CONFIGURATION_BUILD_DIR="$work/build" OBJROOT="$work/obj" SYMROOT="$work/sym" \
    ARCHS="$(uname -m)" PRODUCT_BUNDLE_IDENTIFIER="$group" SWIFT_ACTIVE_COMPILATION_CONDITIONS="$flags" \
    CODE_SIGN_ENTITLEMENTS="$work/Simulator.entitlements" CODE_SIGNING_ALLOWED=YES CODE_SIGN_IDENTITY=- build
  app="$work/build/Magua.app"
  test -f "$app/web/index.html"
  test ! -e "$app/smoke.js"
  if [[ -n "$upgrade" ]]; then
    cp "$here/upgrade-smoke.js" "$app/smoke.js"
  elif [[ "$lab" == 1 ]]; then
    cp lab/smoke.js "$app/"
    cp lab/client.js "$app/lab-client.js"
    plutil -insert NSAppTransportSecurity -json '{"NSAllowsLocalNetworking":true}' "$app/Info.plist"
  else
    cp smoke.js "$app/"
  fi
  codesign --force --sign - --preserve-metadata=identifier,entitlements "$app"
  codesign --verify --strict "$app"
}
case "$phase" in
  start)
    start_phone
    printf 'MAGUA_FRESH_SIM=%s\n' "$device" >> "$GITHUB_ENV"
    trap - EXIT
    exit 0 ;;
  compile)
    compile_app
    printf 'MAGUA_SIM_APP=%s\n' "$app" >> "$GITHUB_ENV"
    exit 0 ;;
  verify)
    device="$MAGUA_FRESH_SIM"
    [[ "$device" =~ ^[A-Fa-f0-9-]{36}$ ]] || exit 1
    app="$MAGUA_SIM_APP" ;;
  all)
    start_phone
    if [[ -n "$upgrade" ]]; then
      (cd "$work/old-source"; work="$work/old-build"; compile_app)
    fi
    compile_app
    xcrun simctl bootstatus "$device" -b ;;
  *) exit 2 ;;
esac
bundle=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Info.plist")
if [[ -n "$upgrade" ]]; then
  old="$work/old-build/build/Magua.app"
  [[ "$bundle" == com.maguanovel.mobile.preview2 ]]
  [[ $(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$old/Info.plist") == "$bundle" ]]
  [[ ! -e "$old/lab-client.js" && ! -e "$app/lab-client.js" ]]
  [[ $(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' "$old/Info.plist") == "$origin" ]]
  [[ $(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' "$app/Info.plist") == 20013 ]]
  echo "Upgrade on a single simulator: $bundle, build $origin to build 20013"
  # Start with the retained old build. Never uninstall, erase or reseed this simulator.
  for expected in seeded nospace interrupted committed upgraded reopened; do
    case "$expected" in
      seeded) xcrun simctl install "$device" "$old" ;;
      nospace) xcrun simctl install "$device" "$app" ;;
    esac
    home=$(xcrun simctl get_app_container "$device" "$bundle" data)
    [[ -d "$home" && ! -e "$home/tmp/result.txt" ]]
    export SIMCTL_CHILD_MAGUA_UPGRADE_STAGE="$expected"
    xcrun simctl launch "$device" "$bundle"
    for attempt in {1..220}; do
      if [[ -s "$home/tmp/result.txt" ]]; then break; fi
      sleep 1
    done
    if [[ -s "$home/tmp/result.txt" ]]; then grep -E '^[a-z-]{1,50}$' "$home/tmp/result.txt" || true; fi
    if [[ "$expected" =~ ^(seeded|upgraded|reopened)$ ]] || ! grep -qx "$expected" "$home/tmp/result.txt"; then
      xcrun simctl io "$device" screenshot "$work/$expected.png"
      if [[ -n "${MAGUA_SCREENS:-}" ]]; then
        mkdir -p "$MAGUA_SCREENS"
        cp "$work/$expected.png" "$MAGUA_SCREENS/"
      fi
    fi
    grep -qx "$expected" "$home/tmp/result.txt"
    xcrun simctl terminate "$device" "$bundle"
    mv "$home/tmp/result.txt" "$work/$expected.txt"
    if [[ "$expected" == seeded ]]; then
      ditto "$home/Library/Application Support/$bundle" "$work/original"
    fi
    python3 - "$home/Library/Application Support/$bundle" "$work/original" "$expected" <<'PY'
import hashlib, json, pathlib, re, sys
root, backup = map(pathlib.Path, sys.argv[1:3])
phase = sys.argv[3]
def require(ok):
    if not ok:
        raise SystemExit('Data integrity check failed in '+phase)
orig = (backup/'novel/shelf.json').read_bytes()
prior = json.loads(orig)
live = (root/'novel/shelf.json').read_bytes()
now = json.loads(live)
oldbook, = prior['records']
book, = now['records']
require(prior['format']==1 and len(oldbook['units'])==2)
require(oldbook['id']==book['id'] and len(book['units'])==2)
if phase in ('seeded','nospace','interrupted'):
    require(orig==live)
else:
    require(now['format']==2 and now['generation']>prior['generation'])
    require((root/'novel'/('shelf-v1-'+str(prior['generation'])+'.json')).read_bytes()==orig)
if phase in ('nospace','interrupted'):
    require(len(list((root/'novel').glob('unit-*.json')))>=2)
for i,(a,b) in enumerate(zip(oldbook['units'],book['units'])):
    require(a['id']==b['id'])
    if now['format']==2:
        meta=b['page']
        key=meta['key']
        require(bool(re.fullmatch('[0-9a-f]{64}',key)))
        body=(root/'novel'/('unit-'+key+'.json')).read_bytes()
        require(len(body)==meta['size'] and hashlib.sha256(body).hexdigest()==key)
        b=json.loads(body)
    require(a['id']==b['id'] and a.get('input')==b.get('input'))
    if phase=='committed':
        require(a==b)
    expected=a['text']+('\n补记：桥边那棵树长高了。' if i==1 and phase in ('upgraded','reopened') else '')
    require(b['text']==expected)
def contact(folder):
    friends=json.loads((folder/'roleplay/shelf.json').read_bytes())['friends']
    (key,room),=friends['rooms'].items()
    require(len(room['messages'])==2 and room['messages'][0][2] in room['forgotten'])
    require(any('第二行' in value or '还有一句没写完' in value for value in friends['drafts'].values()))
    return key,room['messages'],room['memo'],room['remark'],room['forgotten'],friends['drafts']
require(contact(root)==contact(backup))
print('Same simulator, original IDs, two complete chapters, messages, withdrawal and draft verified ('+phase+')')
PY
    if [[ "$expected" == reopened ]]; then echo "Reading checkpoint and immediate replacement verified"; fi
  done
  exit 0
fi
xcrun simctl install "$device" "$app"
home=$(xcrun simctl get_app_container "$device" "$bundle" data)
screens=(home settings style tools pace chat chattools agent library writing actions relaunch)
for expected in saved reopened; do
  if [[ "$lab" == 1 && "$expected" == reopened ]]; then export SIMCTL_CHILD_MAGUA_LAB_OFFLINE=1; fi
  xcrun simctl launch "$device" "$bundle"
  echo "Testing $expected"
  for attempt in {1..225}; do
    if [[ -s "$home/tmp/result.txt" ]]; then
      result=$(<"$home/tmp/result.txt")
      if [[ "$result" == "$expected" ]]; then break; fi
      if [[ "$expected" != reopened || "$result" != saved ]]; then break; fi
    fi
    if (( attempt % 30 == 0 )); then
      echo "Waiting for $expected, poll $attempt"
      for stage in "${screens[@]}"; do
        if test -s "$home/tmp/$stage.png"; then echo "Finished $stage"; fi
      done
    fi
    sleep 1
  done
  if [[ -n "${MAGUA_SCREENS:-}" && "$lab" == 0 ]]; then
    mkdir -p "$MAGUA_SCREENS"
    for stage in "${screens[@]}"; do
      if test -s "$home/tmp/$stage.png"; then cp "$home/tmp/$stage.png" "$MAGUA_SCREENS/"; fi
    done
  fi
  echo "Capturing $expected"
  if [[ -s "$home/tmp/result.txt" ]]; then grep -E '^[a-z-]{1,50}$' "$home/tmp/result.txt" || true; fi
  xcrun simctl io "$device" screenshot "$work/$expected.png"
  if [[ -n "${MAGUA_SCREENS:-}" ]]; then
    mkdir -p "$MAGUA_SCREENS"
    cp "$work/$expected.png" "$MAGUA_SCREENS/"
  fi
  grep -qx "$expected" "$home/tmp/result.txt"
  xcrun simctl terminate "$device" "$bundle"
  if [[ "$lab" == 1 ]]; then echo "Verified chapter text, friend, reply and memory ($expected)"; fi
  echo "Magua: $expected"
done

if [[ -n "${MAGUA_SCREENS:-}" && "$lab" == 0 ]]; then
  python3 - "$home/Library/Application Support/$bundle/novel" <<'PY'
import json, sys, pathlib, hashlib
root=pathlib.Path(sys.argv[1])
shelf=json.loads((root/'shelf.json').read_bytes())
book,=shelf['records']
rows=book['units']
if len(rows)!=2 or shelf['format']!=2:
    raise SystemExit('Unexpected offline directory')
def chapter(row):
    key=row['page']['key']
    path=root/('unit-'+key+'.json')
    raw=path.read_bytes()
    if hashlib.sha256(raw).hexdigest()!=key:raise SystemExit('Chapter digest mismatch')
    return json.loads(raw)['text']
if chapter(rows[0])!='渡船靠岸时，雨停了。\n\n阿宁把船票翻了个面，背后的日期竟是明天。':
    raise SystemExit('First chapter changed')
expected='甲'*8191+'长夜归舟😀'+'乙'*144000+'行\n'*19000+'尾声'
if chapter(rows[1])!=expected:raise SystemExit('Incomplete replacement')
print('Segmented editor, boundary replacement, final caret, return and both complete chapters verified')
PY
  for name in "${screens[@]}"; do
    test -s "$MAGUA_SCREENS/$name.png"
  done
fi

if [[ "$lab" == 1 ]]; then
  unset SIMCTL_CHILD_MAGUA_LAB_OFFLINE
  mv "$home/tmp/result.txt" "$work/offline-reopened.txt"
  test ! -e "$home/tmp/slots.txt"
  for stage in seed resume; do
    export SIMCTL_CHILD_MAGUA_LAB_TRANSFER="$stage"
    xcrun simctl launch "$device" "$bundle"
    for attempt in {1..220}; do
      if [[ -s "$home/tmp/result.txt" ]]; then break; fi
      if [[ "$stage" == seed && -f "$home/tmp/slots.txt" ]] && grep -qx 3 "$home/tmp/slots.txt"; then break; fi
      sleep 1
    done
    xcrun simctl terminate "$device" "$bundle"
    if [[ -s "$home/tmp/result.txt" ]]; then grep -E '^[a-z-]{1,50}$' "$home/tmp/result.txt" || true; fi
    if [[ -f "$home/tmp/slots.txt" ]]; then
      echo "Durable $stage slots: $(tr '\n' ' ' < "$home/tmp/slots.txt")"
    fi
    if [[ "$stage" == seed ]]; then
      test ! -s "$home/tmp/result.txt"
      [[ $(cat "$home/tmp/slots.txt") == $'0\n1\n2\n3' ]]
      echo 'Terminated after durable fourth block, before delivery of its receipt'
    else
      grep -qx resumed "$home/tmp/result.txt"
      python3 - "$home/tmp/slots.txt" <<'PY'
import pathlib, sys
slots = [int(v) for v in pathlib.Path(sys.argv[1]).read_text().splitlines()]
if len(slots) <= 4 or slots != list(range(len(slots))):
    raise SystemExit('Duplicate or missing blocks after restart')
print('Reauthenticated after revocation. Peer verified 3100002 characters and private draft isolation. Device used page index v2.')
PY
    fi
  done
fi
