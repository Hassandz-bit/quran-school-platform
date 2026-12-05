# QuranOS Android beta

The Capacitor 8 app bundles the Vite site locally for Android 7.0 and newer. It uses the same Supabase backend as the website. It provides native back navigation, safe internal links, a branded icon, Android file sharing for exports, offline assets, and a local notification test. The login page offers PWA and APK downloads on the website; those choices are hidden inside the installed APK.

## Build

Use Node 22+, pnpm 10, Java 21 and the Android SDK required by the generated project. Supply only the public Supabase URL and publishable key to Vite. From the repository root:

```sh
corepack pnpm install --frozen-lockfile
VITE_SUPABASE_URL=... VITE_SUPABASE_PUBLISHABLE_KEY=... corepack pnpm exec vite build
cd mobile
npm ci
npm run android:init
cd android
./gradlew assembleDebug
```

On Windows use `gradlew.bat assembleDebug`. The APK is `mobile/android/app/build/outputs/apk/debug/app-debug.apk`. The generated native project is ignored; `configure-android.mjs` reapplies the privacy manifest settings, version, icon and notification tones after `android:init` or `sync`. Copy the verified APK to `client/public/downloads/quranos-android-beta.apk` and verify its public checksum after deploying the website. The native bundle excludes that downloadable APK.

## Native guardian notifications

The Android plugin, guarded token registration, private Supabase queue, FCM dispatcher, notification channels for absence, learning and messages, and per-guardian preferences are in source. Actual background delivery is **off** until Firebase is connected. The guardian UI reports it as unconfigured; PWA notifications remain available.

To activate native delivery:

1. Create a Firebase project and register `com.quranosdz.app` as an Android app. Place its `google-services.json` in `mobile/android/app/` after `android:init`. Do not commit the file.
2. Create a Firebase service account with FCM send permission. Store its JSON in the Supabase Edge secret `FIREBASE_SERVICE_ACCOUNT_JSON`. Never place the private key in Git or web assets.
3. The `native_guardian_push` migration and `send-native-guardian-push` Edge Function are installed in the existing Supabase project. The function checks the private Cron secret before any send.
4. Set a server Cron call to the function using the existing `guardian_phone_push_cron` secret. Only after an end-to-end test, set `native_guardian_push_config.enabled=true` with a privileged server connection.
5. Confirm foreground and background delivery, account switching, opt-out, sound and privacy preferences on a physical Android device. Android channels retain their original sound until reinstall or a new channel ID.

## Release gates

- Verify native Supabase login, logout, school/role isolation, RTL, camera/file picker, document sharing and receipt printing on actual phones.
- Verify offline teacher work and reconnection sync with two school accounts and an interrupted network.
- Keep a stable release signing key under owner control and produce a signed release APK/AAB. The current debug beta uses a local debug key; a build signed with a different key may require uninstalling it first.
- Android does not guarantee spoken alerts in the background or after force-stop. Distinct alert tones and notification text are the supported notification behavior.
