#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
work=$(mktemp -d)
out=${1:?Output directory required}
mkdir -p "$out" "$work"/{classes,dex,res/drawable-nodpi}
tools="$ANDROID_HOME/build-tools/35.0.0"
jar="$ANDROID_HOME/platforms/android-35/android.jar"
test -f "$jar"
bash ../assemble.sh "$work/assets"
cp ../../desktop/resources/icon-windows.png "$work/res/drawable-nodpi/magua.png"
"$tools/aapt2" compile --dir "$work/res" -o "$work/resources.zip"
"$tools/aapt2" link -o "$work/web.apk" -I "$jar" --manifest AndroidManifest.xml -A "$work/assets" "$work/resources.zip"
javac -encoding UTF-8 --release 8 -classpath "$jar" -d "$work/classes" MainActivity.java
jar cf "$work/code.jar" -C "$work/classes" .
"$tools/d8" --min-api 26 --lib "$jar" --output "$work/dex" "$work/code.jar"
(cd "$work/dex" && zip -q "$work/web.apk" classes.dex)
"$tools/zipalign" -f 4 "$work/web.apk" "$work/aligned.apk"
# Generated on this runner for Android sideload testing only. Never included in artifacts.
export TEST_STORE_PASS="$(openssl rand -hex 24)"
keytool -genkeypair -keystore "$work/test.p12" -storetype PKCS12 -storepass:env TEST_STORE_PASS -alias magua-test -keyalg RSA -keysize 2048 -validity 90 -dname "CN=Magua Android Test"
apk="$out/Magua-Android-test.apk"
"$tools/apksigner" sign --ks "$work/test.p12" --ks-pass env:TEST_STORE_PASS --out "$apk" "$work/aligned.apk"
"$tools/apksigner" verify --verbose "$apk"
"$tools/aapt" dump badging "$apk" | grep 'com.maguanovel.mobile.preview'
(cd "$out" && sha256sum *.apk > SHA256SUMS.txt)
