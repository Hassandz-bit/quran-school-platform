import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const vite = readFileSync(new URL("../vite.config.ts", import.meta.url), "utf8");
const worker = readFileSync(new URL("../client/public/sw.js", import.meta.url), "utf8");

test("production build publishes the Vite asset manifest", () => {
  assert.match(vite, /manifest:\s*"asset-manifest\.json"/);
});

test("service worker install precaches same-origin code, styles, fonts, and vector icons", async () => {
  const listeners = new Map();
  const cacheWrites = [];
  let skippedWaiting = false;
  const cache = { addAll: async urls => cacheWrites.push([...urls]) };
  const manifest = {
    "src/main.tsx": { file: "assets/main-a1.js", css: ["assets/main-a1.css"], isEntry: true },
    "src/pages/Attendance.tsx": { file: "assets/attendance-b2.js", css: ["assets/attendance-b2.css"], isDynamicEntry: true },
    "src/pages/Finance.tsx": { file: "assets/finance-c3.js", isDynamicEntry: true, assets: ["assets/fonts/quran.woff2", "assets/icons/mark.svg", "assets/large-image.png"] },
    "external.js": { file: "https://cdn.example.net/external.js" },
    "image.png": { file: "assets/large-image.png" },
  };
  const context = {
    URL,
    Request,
    Set,
    Promise,
    caches: { open: async () => cache },
    fetch: async url => {
      assert.equal(url, "/asset-manifest.json");
      return { ok: true, json: async () => manifest };
    },
    self: {
      location: { origin: "https://quranos.example" },
      registration: { scope: "https://quranos.example/" },
      addEventListener: (name, callback) => listeners.set(name, callback),
      skipWaiting: async () => { skippedWaiting = true; },
    },
  };

  runInNewContext(worker, context);
  let installation;
  listeners.get("install")({ waitUntil: promise => { installation = promise; } });
  await installation;

  assert.equal(cacheWrites.length, 2);
  const shell = cacheWrites[0];
  assert.ok(shell.every(request => request.cache === "reload"));
  const paths = shell.map(request => request.url);
  const pwa = JSON.parse(readFileSync(new URL("../client/public/manifest.webmanifest", import.meta.url), "utf8"));
  for (const path of ["/index.html", "/manifest.webmanifest", "/apple-touch-icon.png?v=3d-2", "/quranos-emblem.svg?v=3d-2", "/pwa-icon-192.svg", ...pwa.icons.map(icon => icon.src)]) {
    assert.ok(paths.includes(new URL(path, context.self.registration.scope).href), path);
  }
  assert.ok(cacheWrites[1].includes("/asset-manifest.json"));
  const precachedAssets = cacheWrites[1];
  for (const file of [
    "assets/main-a1.js",
    "assets/main-a1.css",
    "assets/attendance-b2.js",
    "assets/attendance-b2.css",
    "assets/finance-c3.js",
    "assets/fonts/quran.woff2",
    "assets/icons/mark.svg",
  ]) {
    assert.ok(
      precachedAssets.includes(`https://quranos.example/${file}`),
      `expected ${file} to be precached`,
    );
  }
  assert.equal(precachedAssets.some(url => url.includes("external.js")), false);
  assert.equal(precachedAssets.some(url => url.includes("large-image.png")), false);
  assert.equal(skippedWaiting, true);
});

test("activation removes stale icon caches without clearing unrelated storage", async () => {
  const listeners = new Map();
  const keys = new Set(["quranos-shell-v3", "quranos-runtime-v3", "quranos-shell-v4",
    "quranos-shell-v5", "quranos-runtime-v5",
    "quranos-shell-v6", "quranos-runtime-v6", "other-cache"]);
  let claimed = false;
  runInNewContext(worker, {
    self: {
      addEventListener: (name, callback) => listeners.set(name, callback),
      clients: { claim: async () => { claimed = true; } },
    },
    caches: { keys: async () => [...keys], delete: async key => keys.delete(key) },
  });
  let activation;
  listeners.get("activate")({ waitUntil: promise => { activation = promise; } });
  await activation;
  assert.deepEqual([...keys], ["quranos-shell-v6", "quranos-runtime-v6", "other-cache"]);
  assert.equal(claimed, true);
});

test("large public documents are not forced into the install-time cache", () => {
  assert.match(worker, /large public files remain/);
  assert.match(worker, /runtime\/on-demand/);
  assert.doesNotMatch(worker, /\.pdf\$\//i);
});
