#!/bin/bash
set -euo pipefail
device="$(xcrun simctl list devices available --json | python3 -c '
import sys,json
items=json.load(sys.stdin)["devices"]
phones=[d for k,v in items.items() if "iOS-" in k for d in v if d["name"].startswith("iPhone")]
print(phones[-1]["udid"])')"
echo "$device"
xcrun simctl boot "$device"
xcrun simctl bootstatus "$device" -b
bundle=com.maguanovel.mobile.preview2
xcrun simctl install "$device" "$RUNNER_TEMP/verify/Magua.app"
for expect in saved reopened; do
  xcrun simctl launch "$device" "$bundle"
  home="$(xcrun simctl get_app_container "$device" "$bundle" data)"
  for n in {1..60}; do
    if [[ "$(cat "$home/tmp/result.txt" 2>/dev/null || true)" = "$expect" ]]; then break; fi
    sleep 1
  done
  xcrun simctl io "$device" screenshot "$RUNNER_TEMP/$expect.png"
  test "$(cat "$home/tmp/result.txt")" = "$expect"
  echo "Phone smoke: $expect"
  xcrun simctl terminate "$device" "$bundle"
done
xcrun simctl install "$device" "$RUNNER_TEMP/simulator/Magua.app"
xcrun simctl launch "$device" "$bundle"
sleep 5
xcrun simctl io "$device" screenshot "$RUNNER_TEMP/home.png"
xcrun simctl terminate "$device" "$bundle"
