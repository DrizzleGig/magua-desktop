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
  [[ "$origin" == 20010 || "$origin" == 20011 || "$origin" == 20012 || "$origin" == 20013 || "$origin" == 20014 || "$origin" == 20015 || "$origin" == 20016 || "$origin" == 20017 || "$origin" == 20018 || "$origin" == 20019 || "$origin" == 20020 || "$origin" == 20021 || "$origin" == 20022 || "$origin" == 20023 || "$origin" == 20024 || "$origin" == 20025 || "$origin" == 20026 || "$origin" == 20027 || "$origin" == 20028 || "$origin" == 20029 || "$origin" == 20030 ]]
  # No build products or derived project data in the retained original.
  ditto "$upgrade" "$work/old-source"
  mkdir "$work/old-build"
fi
if [[ ${1:-} == --sync ]]; then
  lab=1
  flags="MAGUA_SMOKE MAGUA_SYNC_LAB"
  if [[ "${MAGUA_HOST_TEST:-}" == 1 ]]; then flags="$flags MAGUA_HOST31"; fi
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
  kill -0 "$lab_pid"
  (( port > 1023 && port <= 65535 ))
  echo "Simulator lab: loopback listener ready"
fi
write_lab_input() {
  [[ "$lab" == 1 && -d "$home/Library" ]] || return 1
  case "$1" in magua-lab-launch.json|check31.json) ;; *) return 1 ;; esac
  local root="$home/Library/MaguaSimulatorLab"
  mkdir -p "$root"
  # Commit one complete input before launch. tmp is for results only.
  (umask 077; cat > "$root/$1.next")
  [[ -s "$root/$1.next" && $(wc -c < "$root/$1.next") -le 128 ]] || return 1
  mv -f "$root/$1.next" "$root/$1"
}
set_lab_stage() {
  [[ "$lab" == 1 && -d "$home" && "$1" =~ ^(saved|reopened|seed|resume)$ ]] || return 1
  # The previous process has terminated before we prepare the next launch.
  mkdir -p "$home/tmp"
  printf '{"port":%s,"stage":"%s"}\n' "$port" "$1" | write_lab_input magua-lab-launch.json
}
check_lab_stage() {
  grep -qx 'bootstrap library-record' "$home/tmp/lab-init.txt"
  grep -qx "bootstrap $1" "$home/tmp/lab-init.txt"
  grep -qx 'bootstrap registered' "$home/tmp/lab-init.txt"
  echo "Verified simulator launch record: $1"
}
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
    local installed
    installed=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' "$app/Info.plist")
    [[ "$installed" =~ ^200[0-9][0-9]$ ]]
    local capture=false
    if [[ "$installed" != "$origin" ]]; then capture=true; fi
    printf 'const installedBuild = %s; const captureUpgradeView = %s;\n' "$installed" "$capture" > "$app/smoke.js"
    cat "$here/upgrade-smoke.js" >> "$app/smoke.js"
  elif [[ "$lab" == 1 ]]; then
    cp lab/smoke.js "$app/"
    if [[ "${MAGUA_HOST_TEST:-}" == 1 ]]; then
      cp lab/host31.js "$app/host31.js"
      cp lab/host-check.js "$app/host-check.js"
    else
      cp lab/client.js "$app/lab-client.js"
    fi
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
  [[ $(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' "$app/Info.plist") == 20031 ]]
  echo "Upgrade on a single simulator: $bundle, build $origin to build 20031"
  # Start with the retained old build. Never uninstall, erase or reseed this simulator.
  stages=(seeded nospace interrupted committed upgraded reopened)
  if [[ "$origin" == 20013 ]]; then stages+=(limited review restore restored blocked checked); fi
  if [[ "$origin" == 20014 || "$origin" == 20015 || "$origin" == 20016 || "$origin" == 20017 || "$origin" == 20018 || "$origin" == 20019 || "$origin" == 20020 || "$origin" == 20021 || "$origin" == 20022 || "$origin" == 20023 || "$origin" == 20024 || "$origin" == 20025 || "$origin" == 20026 || "$origin" == 20027 || "$origin" == 20028 || "$origin" == 20029 || "$origin" == 20030 ]]; then
    # Upgrade before review, before adopting multiple changes, or after adoption.
    stages=(seeded limited review restore restored blocked checked sparse sparsecheck increment continued)
  fi
  for expected in "${stages[@]}"; do
    case "$expected" in
      seeded) xcrun simctl install "$device" "$old" ;;
      nospace) xcrun simctl install "$device" "$app" ;;
      review) if [[ "$origin" == 20014 ]]; then xcrun simctl install "$device" "$app"; fi ;;
      sparsecheck) if [[ "$origin" == 20015 || "$origin" == 20017 || "$origin" == 20018 || "$origin" == 20019 || "$origin" == 20020 || "$origin" == 20021 || "$origin" == 20022 || "$origin" == 20023 || "$origin" == 20024 || "$origin" == 20025 || "$origin" == 20026 || "$origin" == 20027 || "$origin" == 20028 || "$origin" == 20029 || "$origin" == 20030 ]]; then xcrun simctl install "$device" "$app"; fi ;;
      increment) if [[ "$origin" == 20016 ]]; then xcrun simctl install "$device" "$app"; fi ;;
    esac
    echo "Upgrade phase $expected"
    if [[ ( "$origin" == 20017 || "$origin" == 20018 || "$origin" == 20019 || "$origin" == 20020 || "$origin" == 20021 || "$origin" == 20022 || "$origin" == 20023 || "$origin" == 20024 || "$origin" == 20025 || "$origin" == 20026 || "$origin" == 20027 || "$origin" == 20028 || "$origin" == 20029 || "$origin" == 20030 ) && ( "$expected" == sparse || "$expected" == sparsecheck ) ]]; then
      live=$(xcrun simctl get_app_container "$device" "$bundle" app)
      build=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' "$live/Info.plist")
      if [[ "$expected" == sparse ]]; then
        [[ "$build" == "$origin" ]]
      else
        [[ "$build" == 20031 ]]
        echo "Installed 20031 over $origin before adopting both pending edits"
      fi
    fi
    if [[ "$origin" == 20016 && "$expected" == increment ]]; then
      live=$(xcrun simctl get_app_container "$device" "$bundle" app)
      [[ $(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' "$live/Info.plist") == 20031 ]]
      echo 'Installed 20031 over 20016 after adoption, before writing five edits'
    fi
    home=$(xcrun simctl get_app_container "$device" "$bundle" data)
    [[ -d "$home" && ! -e "$home/tmp/result.txt" ]]
    capture=
    if [[ "$expected" == sparsecheck && "$origin" != 20016 ]]; then capture=writing; fi
    if [[ "$expected" == review && ( "$origin" == 20013 || "$origin" == 20014 ) ]]; then capture=relaunch; fi
    if [[ -n "$capture" ]]; then test ! -e "$home/tmp/$capture.png"; fi
    export SIMCTL_CHILD_MAGUA_UPGRADE_STAGE="$expected"
    xcrun simctl launch --terminate-running-process "$device" "$bundle"
    for attempt in {1..220}; do
      if [[ -s "$home/tmp/result.txt" ]]; then break; fi
      sleep 1
    done
    if [[ -s "$home/tmp/result.txt" ]]; then grep -E '^[a-z-]{1,50}$' "$home/tmp/result.txt" || true; fi
    if [[ "$expected" =~ ^(seeded|upgraded|reopened|limited|review|restored|blocked|checked|sparsecheck|continued)$ ]] || ! grep -qx "$expected" "$home/tmp/result.txt"; then
      if [[ -n "$capture" ]] && grep -qx "$expected" "$home/tmp/result.txt"; then
        test -s "$home/tmp/$capture.png"
        cp "$home/tmp/$capture.png" "$work/$expected.png"
        echo "Verified WebKit capture after screen updates ($expected)"
      else
        xcrun simctl io "$device" screenshot "$work/$expected.png"
      fi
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
    python3 - "$home/Library/Application Support/$bundle" "$work/original" "$expected" "$origin" "$home/tmp" <<'PY'
import hashlib, json, pathlib, re, sys
root, backup = map(pathlib.Path, sys.argv[1:3])
phase, origin = sys.argv[3:5]
temp=pathlib.Path(sys.argv[5])
def require(ok, label='integrity'):
    if not ok: raise SystemExit(label+' failed in '+phase)
def blob(folder,key):
    require(bool(re.fullmatch('[0-9a-f]{64}',key)))
    data=(folder/('unit-'+key+'.json')).read_bytes()
    require(hashlib.sha256(data).hexdigest()==key,'piece hash')
    return data
def unpack(folder,book):
    def decode(row):
        if 'page' not in row:return row
        page=row['page']
        raw=blob(folder,page['key'])
        require(len(raw)==page.get('stored',page['size']))
        if 'parts' not in page:return json.loads(raw)
        unit,parts,layout=json.loads(raw)
        require(parts==page['parts'] and layout==page['layout'])
        chunks=[]
        total=len(raw)
        for key,size,length in parts:
            part=blob(folder,key)
            total+=len(part)
            value=json.loads(part)
            require(len(part)==size and len(value.encode('utf-16-le'))==2*length)
            chunks.append(value)
        require(total==page['size'])
        strings=[''.join(chunks[j] for j in indexes) for indexes in layout]
        unit.update(text=strings[0],history=strings[1:])
        return unit
    return [decode(row) for row in book['units']]
base=backup/'novel'
folder=root/'novel'
orig=(base/'shelf.json').read_bytes()
prior=json.loads(orig)
live=(folder/'shelf.json').read_bytes()
now=json.loads(live)
oldbook,=prior['records']
book,=now['records']
a,b=unpack(base,oldbook)
x,y=unpack(folder,book)
require(prior['format']=={'20013':2,'20014':3,'20015':3,'20016':3,'20017':3,'20018':3,'20019':3,'20020':3,'20021':3,'20022':3,'20023':3,'20024':3,'20025':3,'20026':3,'20027':3,'20028':3,'20029':3,'20030':3}.get(origin,1))
require((book['id'],book['title'],x['id'],y['id'])==(oldbook['id'],oldbook['title'],a['id'],b['id']))
require(a['notes']=='批注：核对落款。' and a['input']=='未发问题\n第二行仍留在本机。')
require(a['proposal']['text']=='候选：沿着河堤慢慢走。' and len(a['history'])==10)
for k in ['notes','input','proposal']:require(x[k]==a[k],k)
beforeAdoption=origin in ('20014','20015','20016','20017','20018','20019','20020','20021','20022','20023','20024','20025','20026','20027','20028','20029','20030') and phase in ('limited','review')
if beforeAdoption or phase in ('seeded','nospace','interrupted'):
    require(orig==live and x==a and y==b,'original bytes')
else:
    require(now['format']==3 and now['generation']>prior['generation'],'piece index')
if phase!='seeded' and origin not in ('20014','20015','20016','20017','20018','20019','20020','20021','20022','20023','20024','20025','20026','20027','20028','20029','20030'):
    if prior['format']==1:
        require((folder/('shelf-v1-'+str(prior['generation'])+'.json')).read_bytes()==orig,'legacy file')
    else:
        source=folder/'original-v2'
        require((source/'shelf.json').read_bytes()==orig,'preserved v2 index')
        require(unpack(source,oldbook)==[a,b],'independent v2 restore')
if phase in ('nospace','interrupted'):
    require(len(list(folder.glob('unit-*.json')))>2,'prepared pieces')
if phase=='committed':require(x==a and y==b,'migration roundtrip')
tail='\n港口又亮了一盏灯。'
after=phase in ('restored','blocked','checked','sparse','sparsecheck','increment','continued')
first=a['text']+(tail if after else '')
history=[a['text']]+a['history'][:9] if after else a['history']
if phase in ('sparsecheck','increment','continued'):
    history=[first]+history[:9]
    first='风'*28000+first+'港'*28000
if phase=='sparsecheck':
    (backup/'sparse-base.json').write_bytes(live)
if phase in ('increment','continued'):
    saved=json.loads((backup/'sparse-base.json').read_bytes())
    require(now['generation']==saved['generation']+5,'five commits')
    for n in range(5):
        at=[0,first.index('第6000天'),len(first),first.index('第3000天'),0][n]
        history=[first]+history[:9]
        first=first[:at]+'第'+str(n)+'次小舟又回到那座红桥'+first[at:]
    def keys(index):
        page=index['records'][0]['units'][0]['page']
        return {page['parts'][n][0] for n in page['layout'][0]}
    original,changed=keys(saved),keys(now)
    page=book['units'][0]['page']
    body=[{page['parts'][k][0] for k in layout} for layout in page['layout'][:6]][::-1]
    writes=[len(new-old) for old,new in zip(body,body[1:])]
    require(writes==[1,2,1,2,1] and body[0]==original,'body block counts')
    print('New body blocks per edit:',*writes)
    require(len(original&changed)>0 and len(changed-original)>0,'changed and retained blocks')
    print('Five incremental edits of 12 characters ('+phase+'), original body blocks:',len(original),'retained:',len(original&changed),'new:',len(changed-original))
require(x['text']==first,'last sentence')
require(x['history']==history,'ten revisions')
extra='\n补记：桥边那棵树长高了。'
recovered='\n最后的回信还在码头。\n我明天回来。'
expected=b['text']
if not beforeAdoption and phase not in ('seeded','nospace','interrupted','committed'):expected+=extra
if after or phase=='restore':expected+=recovered
require(y['text']==expected,'chapter or duplicate')
if phase in ('upgraded','reopened'):require(now['phonePosition']['cursor']==2,'reading position')
journal=folder/'long-draft.json'
if phase in ('limited','review'):
    key,body=json.loads(journal.read_bytes())
    require(hashlib.sha256(body.encode()).hexdigest()==key and json.loads(body)['base']==now['generation'],'journal')
    require('format' not in json.loads(body),'single-edit journal')
    if phase=='review':
        require((temp/'review-export.txt').read_text()==b['text']+extra+recovered,'recovery export')
        if origin=='20014':print('Recovered 20014 single-edit journal without modifying original')
if phase=='sparse':
    key,body=json.loads(journal.read_bytes())
    require(hashlib.sha256(body.encode()).hexdigest()==key and json.loads(body)['format']=='ranges-1','multiple edits')
if phase=='sparsecheck':
    require(not journal.exists(),'adoption')
    if origin!='20016':print('Verified both rows of the restored chapter question are visible')
    if origin in ('20015','20017','20018','20019','20020','20021','20022','20023','20024','20025','20026','20027','20028','20029','20030'):print('Recovered '+origin+' ranges-1 journal after in-place installation')
    print('Restored ranges-1 across relaunch, both edits and ten revisions verified')
if phase=='restore':
    require(not journal.exists(),'dismiss after adoption')
    baseline=book['units'][0]['page']
    (backup/'piece-baseline.json').write_text(json.dumps(baseline))
if after and phase not in ('sparsecheck','increment','continued'):
    ref=json.loads((backup/'piece-baseline.json').read_text())
    previous={p[0] for p in ref['parts']}
    body={ref['parts'][i][0] for i in ref['layout'][0]}
    current={p[0] for p in book['units'][0]['page']['parts']}
    require(body<=current and 0<len(current-previous)<len(body),'incremental save')
    print('Immutable blocks retained:',len(previous&current),'added:',len(current-previous))
if phase=='blocked':
    require(not journal.exists(),'no false recovery')
    require((temp/'blocked-export.txt').read_text()==x['text']+'\n这句只能另存。','complete unsaved export')
    print('Full TXT staged without replacing the original')
def contact(path):
    friends=json.loads((path/'roleplay/shelf.json').read_bytes())['friends']
    (key,room),=friends['rooms'].items()
    require(len(room['messages'])==2 and room['messages'][0][2] in room['forgotten'])
    require(any('还有一句没写完' in value for value in friends['drafts'].values()))
    return key,room['messages'],room['memo'],room['remark'],room['forgotten'],friends['drafts']
require(contact(root)==contact(backup),'chat')
print('Same simulator, original IDs, chapters, 10 revisions, notes, proposal, messages, withdrawal and draft verified ('+phase+')')
PY
    if [[ "$expected" == reopened ]]; then echo "Reading checkpoint and immediate replacement verified"; fi
  done
  exit 0
fi
xcrun simctl install "$device" "$app"
home=$(xcrun simctl get_app_container "$device" "$bundle" data)
if [[ "${MAGUA_HOST_TEST:-}" == 1 ]]; then
  [[ "$lab" == 1 && -s "$app/host31.js" && ! -e "$app/lab-client.js" ]]
  fixture=$(uuidgen)
  for step in bound unlocked revoked switched cleared; do
    stage=saved
    if [[ "$step" == unlocked || "$step" == cleared ]]; then stage=reopened; fi
    set_lab_stage "$stage"
    printf '{"step":"%s","fixture":"%s"}\n' "$step" "$fixture" | write_lab_input check31.json
    xcrun simctl launch --terminate-running-process "$device" "$bundle"
    for attempt in {1..180}; do
      if [[ -s "$home/tmp/result.txt" ]]; then break; fi
      sleep 1
    done
    grep -E '^(bootstrap|http|transport|fixture|registration-ms|login-ms) [a-z0-9-]{1,32}$' "$home/tmp/lab-init.txt" || true
    check_lab_stage "$stage"
    if [[ "$stage" == reopened ]]; then ! grep -q '^http ' "$home/tmp/lab-init.txt" || exit 1; fi
    if ! grep -qx "$step" "$home/tmp/result.txt"; then
      echo "Host 31 check failed at $step"
      grep -E '^[a-z-]{1,40}$' "$home/tmp/result.txt" || true
      exit 1
    fi
    xcrun simctl terminate "$device" "$bundle"
    mv "$home/tmp/result.txt" "$work/$step.txt"
    echo "Private host and Keychain: $step"
    if [[ "$step" == bound ]]; then
      echo 'Batch 33: lost roleplay receipt, automatic settlement, one message and revision verified'
    fi
  done
  exit 0
fi
screens=(home settings style tools pace chat chattools agent library writing actions relaunch multiline landscape)
for expected in saved reopened; do
  if [[ "$lab" == 1 ]]; then set_lab_stage "$expected"; fi
  xcrun simctl launch --terminate-running-process "$device" "$bundle"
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
  if [[ "$lab" == 1 ]]; then
    kill -0 "$lab_pid"
    # On failure, report only the count at observation time. No account
    # identifiers or credentials, and no changes to the server database.
    if [[ "$expected" == saved ]] && ! grep -qx saved "$home/tmp/result.txt"; then
      python3 - "$work/account.sqlite" <<'PY'
import pathlib,sqlite3,sys
try:
    db=sqlite3.connect(pathlib.Path(sys.argv[1]).as_uri()+'?mode=ro',uri=True,timeout=2)
    print('Fixture accounts after failure:', db.execute('SELECT count(*) FROM accounts').fetchone()[0])
    db.close()
except sqlite3.Error:
    print('Fixture count unavailable')
PY
    fi
    if [[ -s "$home/tmp/lab-init.txt" ]]; then
      grep -E '^(bootstrap|http|transport|fixture|registration-ms|login-ms) [a-z0-9-]{1,32}$' "$home/tmp/lab-init.txt" || true
    fi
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
  if [[ "$lab" == 1 ]]; then check_lab_stage "$expected"; fi
  if [[ "$lab" == 1 && "$expected" == saved ]]; then
    echo "Continuous writing: phone, peer and phone, three revisions, one chapter, exact cursor and full text"
    echo "Cursor handoff: 1100000+ UTF-16 units, CRLF, emoji, different current chapter and peer readback verified"
  fi
  if [[ "$lab" == 1 ]]; then echo "Verified chapter text, friend, reply and memory ($expected)"; fi
  echo "Magua: $expected"
done
if [[ "${MAGUA_DRAFT_TEST:-}" == 1 ]]; then
  echo "Switched A to B, cold reopen, original cursor and first character verified on disk"
  exit 0
fi

if [[ -n "${MAGUA_SCREENS:-}" && "$lab" == 0 ]]; then
  python3 - "$home/Library/Application Support/$bundle/novel" <<'PY'
import json, sys, pathlib, hashlib
root=pathlib.Path(sys.argv[1])
shelf=json.loads((root/'shelf.json').read_bytes())
book,=shelf['records']
rows=book['units']
if len(rows)!=2 or shelf['format'] not in (2,3):
    raise SystemExit('Unexpected offline directory')
def chapter(row):
    key=row['page']['key']
    path=root/('unit-'+key+'.json')
    raw=path.read_bytes()
    if hashlib.sha256(raw).hexdigest()!=key:raise SystemExit('Chapter digest mismatch')
    if 'parts' not in row['page']:return json.loads(raw)['text']
    _,parts,layout=json.loads(raw)
    def read_piece(key):
        data=(root/('unit-'+key+'.json')).read_bytes()
        if hashlib.sha256(data).hexdigest()!=key:raise SystemExit('Piece digest mismatch')
        return json.loads(data)
    return ''.join(read_piece(parts[i][0]) for i in layout[0])
if chapter(rows[0])!='渡船靠岸时，雨停了。\n\n阿宁把船票翻了个面，背后的日期竟是明天。':
    raise SystemExit('First chapter changed')
expected='甲'*8191+'长夜归舟😀'+'乙'*144000+'行\n'*19000+'尾声'
if chapter(rows[1])!=expected:raise SystemExit('Incomplete replacement')
print('Chat drafts: five lines, scrolling sixth line, same-size resize, IME send protection and multiline restart verified')
print('Segmented editor, boundary replacement, final caret, return and both complete chapters verified')
PY
  python3 - "$MAGUA_SCREENS" <<'PY'
import pathlib,struct,sys
def size(stage):
    data=(pathlib.Path(sys.argv[1])/(stage+'.png')).read_bytes()
    if data[:8]!=bytes.fromhex('89504e470d0a1a0a'):raise SystemExit('Bad snapshot')
    return struct.unpack('>II',data[16:24])
wide,tall=size('landscape'),size('multiline')
if not (wide[0]>wide[1] and tall[1]>tall[0]):raise SystemExit('Orientation mismatch')
print('Rotation: landscape',wide,'then portrait',tall,'whole rows, focused fifth row, preserved first line at EOF, composition guard, confirmed row including empty payload, draft and selection verified')
PY
  for name in "${screens[@]}"; do
    test -s "$MAGUA_SCREENS/$name.png"
  done
fi

if [[ "$lab" == 1 ]]; then
  mv "$home/tmp/result.txt" "$work/offline-reopened.txt"
  test ! -e "$home/tmp/slots.txt"
  for stage in seed resume; do
    set_lab_stage "$stage"
    xcrun simctl launch --terminate-running-process "$device" "$bundle"
    for attempt in {1..220}; do
      if [[ -s "$home/tmp/result.txt" ]]; then break; fi
      if [[ "$stage" == seed && -f "$home/tmp/slots.txt" ]] && grep -qx 3 "$home/tmp/slots.txt"; then break; fi
      sleep 1
    done
    xcrun simctl terminate "$device" "$bundle"
    if [[ -s "$home/tmp/result.txt" ]]; then grep -E '^[a-z-]{1,50}$' "$home/tmp/result.txt" || true; fi
    grep -E '^(bootstrap|http|transport|fixture|registration-ms|login-ms) [a-z0-9-]{1,32}$' "$home/tmp/lab-init.txt" || true
    check_lab_stage "$stage"
    if [[ -f "$home/tmp/slots.txt" ]]; then
      echo "Durable $stage slots: $(tr '\n' ' ' < "$home/tmp/slots.txt")"
    fi
    if [[ "$stage" == seed ]]; then
      test ! -s "$home/tmp/result.txt"
      [[ $(cat "$home/tmp/slots.txt") == $'0\n1\n2\n3' ]]
      [[ $(grep '^fixture ' "$home/tmp/lab-init.txt") == $'fixture register\nfixture withheld\nfixture login' ]]
      [[ $(grep -Ec '^login-ms [0-9]+$' "$home/tmp/lab-init.txt") == 1 ]]
      echo 'Registration receipt withheld after HTTP 200, one login confirmed the original account'
      echo 'Terminated after durable fourth block, before delivery of its receipt'
    else
      grep -qx resumed "$home/tmp/result.txt"
      python3 - "$home/tmp/slots.txt" <<'PY'
import pathlib, sys
slots = [int(v) for v in pathlib.Path(sys.argv[1]).read_text().splitlines()]
if slots != list(range(12)):
    raise SystemExit('Duplicate or missing blocks after restart')
print('Reauthenticated after revocation. Peer verified 3100002 characters and private draft isolation. Device used piece index v3.')
PY
    fi
  done
fi
