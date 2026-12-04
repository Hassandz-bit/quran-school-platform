# QuranOS Android foundation (not a release APK)

This isolated Capacitor 8 workspace packages the existing Vite bundle locally; it does not point the native WebView at an arbitrary remote website. No production web build configuration or database is changed.

## First debug build

Requirements: Node 22+, pnpm 10, Android Studio and its compatible JDK/SDK (install the SDK required by the generated Gradle project). Supply the existing public VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in the web build environment. Never use a service-role key. Use a test Supabase environment for device testing.

From repository root:
```sh
corepack pnpm install --frozen-lockfile
corepack pnpm build
cd mobile
npm install
npm run android:init
npm run sync
cd android
./gradlew assembleDebug
```
On Windows use gradlew.bat assembleDebug. Output: android/app/build/outputs/apk/debug/app-debug.apk under mobile/. Keep the generated native project and dependency lock under version control once native integration begins; the generated directory is ignored in this initial scaffold only.

## Release gates

- Verify native WebView origin compatibility, Supabase PKCE authentication and approved deep-link callbacks, logout/account switching and school/role isolation.
- Verify navigation/back button, RTL, accessibility, screen insets, camera/file picker and receipt printing.
- Test teacher offline storage and synchronization on a real Android phone, including cache isolation.
- Add native FCM registration, token ownership and revocation, server-side delivery with existing guardian preferences and deduplication. Browser Web Push is not a substitute for native FCM.
- Provide opt-in notification channels and privacy-aware speech only where the Android OS permits. Do not promise background speech after force-stop or when device settings prevent it.
- Add branded launcher assets; create a stable signing key under owner control and produce a signed release APK/AAB after tests. Never commit signing secrets.
- Pin dependencies with an npm lockfile before CI/release. This scaffold is not yet built, signed or tested on a device.
