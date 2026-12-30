# Orbit PMM for Android 5.1.0

## Install

Open the signed `Orbit-PMM-5.1.0.apk` on Android 8 or newer with a current Android System WebView. If prompted, allow installation from the app that opened the file. Select **Update** if you have the official 5.0.1 launcher. Both versions use `app.vercel.orbitpmm`. The app bundle (.aab) is for Play Console.

The app runs the bundled React interface and Stellar client in a Capacitor WebView. The bottom navigation opens Markets, Feed, Ranks, Portfolio and Profile. Android handles the launch screen, wallet prompts, notifications, sharing and supported Orbit links. Live operations use Stellar Testnet and the existing Orbit social API. Only test XLM is supported.

## Wallets and offline use

- **Connect wallet → Device wallet** creates or reopens a Testnet wallet on this installation. Android Keystore protects its encrypted seed. Unlocking and signing require an enrolled strong biometric. The native plugin returns the public key or a signature to the web interface. No seed export or backup is available. Uninstalling, clearing storage or changing biometric enrollment can permanently remove access.
- **Temporary wallet** works for the current session without biometrics. Browser storage, including temporary wallets from the 5.0.1 launcher, stays separate.
- A bundled market snapshot is available on first launch. After a successful sync the device stores the latest public market history, excluding wallet balances and positions. Reconnect to refresh prices, trade or publish a post.

## Alerts and links

Tap the bell, enable **Device notifications** and grant the Android permission. Android WorkManager requests checks about every 15 minutes when connected. The schedule depends on the OS, battery settings and network. Checks cover saved markets in their last hour of trading, new posts from followed traders and activity on your predictions when connected. Reconnect your wallet after restarting for personalized activity. Odds and settlement rules run while Orbit is open. Turn off device notifications to cancel background work. The app does not use Firebase or require a dedicated worker server.

The website must serve the matching certificate fingerprint at `/.well-known/assetlinks.json` for verified Android App Links. A new Play signing certificate also needs to be listed there. Share links use the public site so people can open them in a browser.

## Build

Use Node.js 22.12+ and npm, JDK 21, Android SDK platform 36, build tools 36.0.0, Bash and sha256sum. Set ANDROID_HOME to the SDK. The Gradle wrapper uses 8.14.3. From the repository root run

```sh
npm ci
npm run build
npx cap sync android
(cd mobile/android && ./gradlew :app:assembleDebug)
```

A debug build uses a different certificate. Use a separate emulator to avoid removing an installed wallet. Debug builds point to the same Testnet and public social service.

For a release, set ORBIT_SIGNING_DIR to a private directory outside the repository containing `orbit.p12` (PKCS12, alias `orbit`) and a mode 600 `password` file for the store and key. Use the original certificate for updates. Optionally place Google's bundletool at `$ANDROID_HOME/bundletool.jar` for bundle validation.

```sh
npm run build:android
(cd release && sha256sum -c SHA256SUMS)
```

This syncs the UI, removes the website's installer from the bundled assets, builds and checks both signed packages and writes them to `release/`. The public download file is updated separately. No deployment or Play submission occurs.

## Tests

Run `npm test` for logic checks. With Chromium installed, start `npm run dev` and run `npm run test:mobile` in another shell. The mobile UI suite uses a simulated Capacitor bridge and blocks remote requests. It covers layout, wallet cancellation, notification opt-in, navigation, image sharing and offline browsing. On a phone also verify biometric unlock and signing, share targets, notification delivery under battery restrictions, verified links and airplane-mode relaunch.
