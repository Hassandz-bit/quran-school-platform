# QuranOS Android beta

This Capacitor 8 workspace packages the existing Vite bundle locally. The first installable debug beta is published at `client/public/downloads/quranos-android-beta.apk` and linked from the login page. It is for Android 7.0 or newer. The APK is not a signed production release and has not been verified on a physical device.

## First debug build

Requirements: Node 22+, pnpm 10, Android Studio and its compatible JDK/SDK (install the SDK required by the generated Gradle project). Supply the existing public VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in the web build environment. Never use a service-role key. Use a test Supabase environment for device testing.

From repository root:
```sh
corepack pnpm ci --frozen-lockfile
VITE_SUPABASE_URL=... VITE_SUPABASE_PUBLISHABLE_KEY=... corepack pnpm exec vite build
cd mobile
npm ci
npm run android:init
npm run sync
cd android
./gradlew assembleDebug
```
On Windows use gradlew.bat assembleDebug. Output: android/app/build/outputs/apk/debug/app-debug.apk under mobile/. The npm lockfile is committed. The generated native directory remains ignored; rebuild the debug APK and copy it to `client/public/downloads/quranos-android-beta.apk` when updating the mobile client. Update the checksum and verify the public URL after deployment.

## Release gates

- Verify native WebView origin compatibility, Supabase PKCE authentication and approved deep-link callbacks, logout/account switching and school/role isolation.
- Verify navigation/back button, RTL, accessibility, screen insets, camera/file picker and receipt printing.
- Test teacher offline storage and synchronization on a real Android phone, including cache isolation.
- Add native FCM registration, token ownership and revocation, server-side delivery with existing guardian preferences and deduplication. Browser Web Push is not a substitute for native FCM.
- Provide opt-in notification channels and privacy-aware speech only where the Android OS permits. Do not promise background speech after force-stop or when device settings prevent it.
- Add branded launcher assets; create a stable signing key under owner control and produce a signed release APK/AAB after tests. Never commit signing secrets.
- Pin dependencies with an npm lockfile before CI/release. The debug beta has been built locally, but is not signed with a stable release key or tested on a physical device. Installing a later debug build with another key may require uninstalling this beta first.
