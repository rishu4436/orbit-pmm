#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
: "${ANDROID_HOME:?Set ANDROID_HOME to the Android SDK}"
: "${ORBIT_SIGNING_DIR:?Set ORBIT_SIGNING_DIR to the private signing directory}"
npm run build
npx cap sync android
# Avoid embedding a previous release or the website's domain association in the APK.
node --input-type=module <<'JS'
import {rmSync} from 'node:fs'
for (const artifact of ['Orbit-PMM-v5.apk','Orbit-PMM-v5.apk.sha256','.well-known/assetlinks.json']) {
  rmSync('mobile/android/app/src/main/assets/public/'+artifact,{force:true})
}
JS
(
 cd mobile/android
 "${GRADLE_BIN:-./gradlew}" :app:assembleRelease :app:bundleRelease --console plain
)
mkdir -p release
cp mobile/android/app/build/outputs/apk/release/app-release.apk release/Orbit-PMM-5.1.0.apk
cp mobile/android/app/build/outputs/bundle/release/app-release.aab release/Orbit-PMM-5.1.0.aab
cd release
"$ANDROID_HOME/build-tools/36.0.0/apksigner" verify --verbose --print-certs Orbit-PMM-5.1.0.apk
"$ANDROID_HOME/build-tools/36.0.0/zipalign" -c 4 Orbit-PMM-5.1.0.apk
jarsigner -verify Orbit-PMM-5.1.0.aab > ../mobile/android/app/build/verify-bundle.log
if [[ -f "$ANDROID_HOME/bundletool.jar" ]]; then
  java -jar "$ANDROID_HOME/bundletool.jar" validate --bundle=Orbit-PMM-5.1.0.aab > ../mobile/android/app/build/validate-bundle.log
fi
sha256sum Orbit-PMM-5.1.0.apk Orbit-PMM-5.1.0.aab > SHA256SUMS
