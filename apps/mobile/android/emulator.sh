#!/bin/bash
# Prepare the SDK and a clean phone on the temporary Linux host. The emulator
# alone runs in a networkless container with the runner's UID and KVM group.
set -euo pipefail
test "$RUNNER_ENVIRONMENT" = github-hosted
test -c /dev/kvm
sdk="$ANDROID_HOME"
test "$(stat -c %G /dev/kvm)" = kvm
test -s "$1"
dir="$RUNNER_TEMP/magua-avd"
mkdir "$dir"
export ANDROID_USER_HOME="$dir/android" ANDROID_AVD_HOME="$dir/android/avd"
mkdir -p "$ANDROID_AVD_HOME" "$dir/.android"
export PATH="$sdk/emulator:$sdk/platform-tools:$sdk/cmdline-tools/latest/bin:$PATH"
image='system-images;android-35;google_apis;x86_64'
sdkmanager "$image" platform-tools emulator > "$dir/sdk.log"
avdmanager create avd -n magua -k "$image" --device pixel_4 -p "$ANDROID_AVD_HOME/magua.avd" <<<no
test -s "$ANDROID_AVD_HOME/magua.ini"
cp "$1" "$dir/phone.apk"
cp "$(dirname "$0")/smoke.sh" "$dir/smoke.sh"
docker build -t magua-emulator - <<'DOCKER'
FROM ubuntu:24.04
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    python3 libasound2t64 libdbus-1-3 libnss3 libx11-6 libxcomposite1 libxcursor1 libxi6 libxtst6 \
    libxrandr2 libxrender1 libxcb1 libxkbcommon0 libpulse0 libgl1 libgles2 libfontconfig1 \
    libunwind8 libvulkan1 libxfixes3 libsm6 libice6 libxext6 libxkbcommon-x11-0 libglib2.0-0t64 \
    libdrm2 libgbm1 libusb-1.0-0 libx11-xcb1 libxdamage1 libuuid1
DOCKER
docker run --rm --network=none --cap-drop=ALL --security-opt=no-new-privileges \
  --device=/dev/kvm:/dev/kvm:rw --group-add="$(stat -c %g /dev/kvm)" \
  --user="$(id -u):$(id -g)" --shm-size=1g \
  -v "$sdk:$sdk:ro" -v "$dir:$dir:rw" -w "$dir" \
  -e ANDROID_HOME -e ANDROID_USER_HOME -e ANDROID_AVD_HOME -e HOME="$dir" -e RUNNER_TEMP="$dir" \
  magua-emulator bash smoke.sh "$dir/phone.apk"
cp "$dir"/android-*.png "$RUNNER_TEMP/"
