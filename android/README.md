# Android 5.0.1 launcher archive

The current bundled Android project and installation instructions are in [mobile](../mobile/README.md). This directory documents the previous browser launcher.

On Android 8 or newer, download the file and tap it to install. Android may ask to allow this browser to install apps. Launch Orbit PMM and select **Connect wallet**. Choose a temporary wallet for test XLM or a passkey on a supported device. Temporary wallets belong to the browser tab. Closing the tab can lose access to that wallet. Freighter requires a compatible browser extension.

The launcher opens https://orbitpmm.vercel.app/ as a Trusted Web Activity. The browser handles wallet prompts, storage, navigation and TLS. If trusted tabs are unavailable, Orbit opens in the browser. This requires internet access and uses Stellar Testnet. The APK contains no private keys, database configuration, native wallet or background service.

## Build and sign

Use Linux, Java 21, Android SDK Platform 35, Build Tools 35.0.0, Bash, curl, zip and unzip. Set ANDROID_HOME to your Android SDK. Set ORBIT_SIGNING_DIR to a private directory outside the project containing a PKCS12 keystore named orbit.p12 with alias orbit and a mode 600 password file named password. Use the same signing certificate when updating an existing installation.

Run `bash android/build.sh` from the repository root. It checks pinned dependencies, compiles the launcher, signs and verifies `release/Orbit-PMM-v5.apk`. For a separate distribution use your own application ID and domain, and publish your certificate SHA-256 fingerprint in the corresponding Digital Asset Links file. For an official release, copy the verified APK to public and regenerate the checksum there.

The launcher uses AndroidX Browser, Core, Collection, Concurrent Futures and Annotation, and the Guava ListenableFuture interface under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0).
