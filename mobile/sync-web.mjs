import { cp, access, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
const source = fileURLToPath(new URL("../client/dist/", import.meta.url));
const target = fileURLToPath(new URL("./www/", import.meta.url));
await access(join(source, "index.html"));
await access(join(source, "asset-manifest.json"));
await rm(target, { recursive: true, force: true });
await cp(source, target, { recursive: true });
// The downloadable APK belongs to the hosted website, not inside the native bundle.
await rm(join(target, "downloads", "quranos-android-beta.apk"), { force: true });
console.log("QuranOS web assets copied to mobile/www.");
