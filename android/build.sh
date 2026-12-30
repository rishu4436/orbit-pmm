#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
root=$PWD
src=$root/android
cache=$root/.local/android-tools
sdk=${ANDROID_HOME:?Set ANDROID_HOME}
bt=$sdk/build-tools/35.0.0
platform=$sdk/platforms/android-35/android.jar
keys=${ORBIT_SIGNING_DIR:?Set ORBIT_SIGNING_DIR to the private signing directory}
mkdir -p "$cache" "$root/release"
cd "$cache"
if ! sha256sum -c "$src/dependencies.sha256" >/dev/null 2>&1; then
  get_android_lib(){
   curl -fsSL --retry 2 "https://dl.google.com/dl/android/maven2/androidx/$1" -o "$2.aar"
  }
  get_android_lib browser/browser/1.8.0/browser-1.8.0.aar browser &
  get_android_lib core/core/1.9.0/core-1.9.0.aar core &
  curl -fsSL https://dl.google.com/dl/android/maven2/androidx/annotation/annotation/1.3.0/annotation-1.3.0.jar -o annotation.jar &
  curl -fsSL https://dl.google.com/dl/android/maven2/androidx/collection/collection/1.1.0/collection-1.1.0.jar -o collection.jar &
  curl -fsSL https://dl.google.com/dl/android/maven2/androidx/concurrent/concurrent-futures/1.1.0/concurrent-futures-1.1.0.jar -o future.jar &
  curl -fsSL https://repo.maven.apache.org/maven2/com/google/guava/listenablefuture/1.0/listenablefuture-1.0.jar -o listenable.jar &
  curl -fsSL https://dl.google.com/dl/android/maven2/com/android/tools/r8/8.7.18/r8-8.7.18.jar -o r8.jar &
  wait
fi
sha256sum -c "$src/dependencies.sha256"
for name in core browser; do unzip -p "$name.aar" classes.jar > "$name.jar"; done
out=$(mktemp -d "$cache/build.XXXXXX")
mkdir "$out/classes"
java -jar ecj.jar -8 -bootclasspath "$platform:$bt/core-lambda-stubs.jar" \
    -cp browser.jar:annotation.jar:core.jar -d "$out/classes" "$src/OrbitActivity.java"
(cd "$out/classes" && zip -qr "$out/launcher.jar" .)
java -cp r8.jar com.android.tools.r8.R8 --release --min-api 26 --lib "$platform" \
    --pg-conf "$src/rules.pro" --output "$out" "$out/launcher.jar" \
    core.jar browser.jar annotation.jar collection.jar future.jar listenable.jar
"$bt/aapt2" compile --dir "$src/res" -o "$out/res.zip"
"$bt/aapt2" link -I "$platform" --manifest "$src/AndroidManifest.xml" -o "$out/app.apk" "$out/res.zip"
cd "$out"
zip -q app.apk classes.dex
"$bt/zipalign" -f 4 app.apk aligned.apk
apk=$root/release/Orbit-PMM-v5.apk
"$bt/apksigner" sign --ks "$keys/orbit.p12" --ks-key-alias orbit --ks-pass "file:$keys/password" --out "$apk" aligned.apk
"$bt/apksigner" verify --verbose --print-certs "$apk"
"$bt/aapt" dump badging "$apk" | grep -E '^(package|sdkVersion|targetSdkVersion|launchable-activity)'
sha256sum "$apk"
