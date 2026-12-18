# BETA mobile packages

Run from `mobile/` in a clean checkout with Node 22 or newer and the Xcode or Android build tools. Both apps use `com.mingalevd88.beta`. The app uses locally packaged resources. Music from the network still needs an internet connection.

```sh
npm ci --no-fund --no-audit --ignore-scripts
npm run prepare:web
./node_modules/.bin/cap add android
node brand.mjs android
(cd android && ./gradlew :app:assembleRelease)
```

Sign the release APK with the existing private key using Android Build Tools before installing. Keep that key outside the repository. Updates must use the same certificate and a higher version code.

For iPhone, run the same preparation, then use `cap add ios` and `node brand.mjs ios` on macOS. See `.github/workflows/mobile-packages.yml` for the device build and packaging commands. The IPA has an ad hoc code signature without an Apple provisioning profile. AltStore or Sideloadly must re-sign it for the user's iPhone.

The generated `android/`, `ios/` and `www/` folders are local build outputs. After web changes, run `npm run prepare:web` and `./node_modules/.bin/cap sync` for existing projects.
