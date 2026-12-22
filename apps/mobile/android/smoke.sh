#!/bin/bash
set -euo pipefail
sdk="$ANDROID_HOME"
export PATH="$sdk/emulator:$sdk/platform-tools:$PATH"
emulator -list-avds | grep -F magua
emulator -accel-check
adb start-server
emulator -accel on -avd magua -no-window -no-metrics -no-audio -no-boot-anim -no-snapshot -gpu swiftshader -camera-back none -camera-front none -memory 2560 -cores 3 -skin 720x1280 > "$RUNNER_TEMP/emulator.log" 2>&1 &
pid=$!
trap 'adb emu kill || true' EXIT
for n in {1..180}; do
  if ! kill -0 "$pid" 2>/dev/null; then tail -50 "$RUNNER_TEMP/emulator.log"; exit 1; fi
  if adb devices | grep -q 'emulator-'; then break; fi
  sleep 1
done
if ! timeout 240s adb wait-for-device; then
  echo "No Android target (KVM)"
  tail -60 "$RUNNER_TEMP/emulator.log"
  exit 1
fi
echo "Device connected (KVM)"
for attempt in {1..320}; do
  if [[ "$(adb shell getprop sys.boot_completed | tr -d '\r')" = 1 ]]; then break; fi
  kill -0 "$pid"
  sleep 2
done
if [[ "$(adb shell getprop sys.boot_completed | tr -d '\r')" != 1 ]]; then
  tail -40 "$RUNNER_TEMP/emulator.log"
  exit 1
fi
echo 'System booted'
adb shell input keyevent KEYCODE_WAKEUP
adb shell settings put secure show_ime_with_hard_keyboard 0
adb shell wm dismiss-keyguard
for n in {1..60}; do
  if adb shell pm path android 2>/dev/null | grep -q '^package:'; then break; fi
  sleep 2
done
adb shell pm path android | grep '^package:'
adb install --no-incremental "$1"
app=com.maguanovel.mobile.preview
launch() {
  adb shell am start -W -n "$app/.MainActivity"
  sleep 4
}
find_ui() {
  echo "Checking screen for $1"
  for attempt in {1..6}; do
    adb shell uiautomator dump /sdcard/phone.xml >/dev/null || { sleep 1; continue; }
    adb exec-out cat /sdcard/phone.xml > "$RUNNER_TEMP/ui.xml"
    if python3 - "$RUNNER_TEMP/ui.xml" "$1" "${2:-tap}" <<'PY'
import re, sys, subprocess, xml.etree.ElementTree as ET
nodes = ET.parse(sys.argv[1]).iter('node')
for node in nodes:
    label = (node.get('text') or '') + (node.get('content-desc') or '')
    if sys.argv[2] not in label and node.get('class') != sys.argv[2]:
        continue
    if sys.argv[3] == 'tap':
        a,b,c,d = map(int,re.findall(r'\d+',node.get('bounds')))
        subprocess.run(['adb','shell','input','tap',str((a+c)//2),str((b+d)//2)],check=True)
    sys.exit(0)
sys.exit(1)
PY
    then return; fi
    sleep 1
  done
  head -c 4600 "$RUNNER_TEMP/ui.xml"
  exit 1
}
launch
adb exec-out screencap -p > "$RUNNER_TEMP/android-home.png"
find_ui '长篇小说'
find_ui '新建作品'
find_ui 'android.widget.EditText'
adb shell input text TestBook
if adb shell dumpsys input_method | grep -F 'mInputShown=true' >/dev/null; then adb shell input keyevent KEYCODE_BACK; fi
find_ui '开始'
find_ui 'android.widget.EditText'
adb shell input text River123
if adb shell dumpsys input_method | grep -F 'mInputShown=true' >/dev/null; then adb shell input keyevent KEYCODE_BACK; fi
find_ui '已存本机' check
adb shell am force-stop "$app"
launch
find_ui '长篇小说'
find_ui 'TestBook'
find_ui 'River123' check
adb exec-out screencap -p > "$RUNNER_TEMP/android-reopened.png"
echo 'Cold start and saved text verified'
