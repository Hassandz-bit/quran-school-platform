import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = path => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("primary QuranOS surfaces use the approved mark and descriptor", async () => {
  const [login, shell, parentShell, locale] = await Promise.all([
    read("client/src/pages/Login.tsx"),
    read("client/src/components/AppShell.tsx"),
    read("client/src/components/ParentShell.tsx"),
    read("client/src/lib/locale.ts"),
  ]);

  assert.match(login, /src="\/pwa-icon\.svg\?v=3d-2"/);
  assert.match(login, /object-contain/);
  assert.match(login, /منصة المدارس القرآنية/);
  assert.match(login, /أصالة الرسالة\.\.\. وحداثة الوسيلة/);
  assert.match(login, /alt=.*t.descriptor.*t.tagline/);
  assert.doesNotMatch(login, /منصة المدرسة القرآنية الذكية/);

  assert.match(shell, /<SchoolIdentity name=\{schoolName \?\? fallbackSchoolName\} logoUrl=\{logoUrl\}/);
  assert.match(shell, /Quran/);
  assert.match(shell, /text-\[#DAAF37\]/);

  assert.match(parentShell, /src="\/quranos-emblem\.svg\?v=3d-2"/);
  assert.match(parentShell, /<SchoolIdentity name=\{schoolName\} logoUrl=\{schoolLogoUrl\}/);
  assert.match(locale, /"brand\.school": "منصة المدارس القرآنية"/);
  assert.match(locale, /"brand\.school": "Quran Schools Platform"/);
});

test("web icons share the full mark with both lines and preserve the safe zone", async () => {
  const { createHash } = await import("node:crypto");
  const variants = [
    ["pwa-icon.svg", 512, 0, 0, 512],
    ["pwa-icon-192.svg", 192, 0, 0, 512],
    ["pwa-icon-maskable.svg", 512, 62, 43, 388],
    ["quranos-emblem.svg", 512, 0, 0, 512],
  ];
  const fullMark = "2eb22979959fb46f0fe4d7986240d8949199c57a0df120a5907f563a24a3d314";
  const compactMark = "e030e672efd729cc2171eaad5909e9e1f2c5dd0a452b7186391745ca45b203bf";
  for (const [name, size, x, y, extent] of variants) {
    const source = await read("client/public/" + name);
    const compact = name === "quranos-emblem.svg";
    const viewBox = compact ? "24 26 464 464" : "0 0 512 512";
    assert.ok(source.includes('width="' + size + '" height="' + size + '" viewBox="' + viewBox + '"'));
    assert.match(source, /<title>QuranOS — منصة المدارس القرآنية<\/title>/);
    if (compact) {
      assert.doesNotMatch(source, /<rect/);
    } else {
      assert.match(source, /aria-label="QuranOS — منصة المدارس القرآنية"/);
      assert.match(source, /<desc>أصالة الرسالة\.\.\. وحداثة الوسيلة<\/desc>/);
      assert.match(source, /<rect width="512" height="512"/);
    }
    if (name === "pwa-icon-maskable.svg") {
      // Extremes of the arch, wordmark, Arabic title and gold rules on the 1254px source.
      const points = [[640, 42], [140, 941], [1098, 948], [186, 1094], [1072, 1094], [185, 1157], [1073, 1157], [933, 1177], [321, 1177]];
      for (const [u, v] of points) {
        const radius = Math.hypot(x + u * extent / 1254 - 256, y + v * extent / 1254 - 256);
        assert.ok(radius < 512 * 0.4, "The full mark must fit the maskable safe circle");
      }
    }
    const image = source.match(/<image x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)" href="data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})"\/>/);
    assert.ok(image, "Expected a self-contained JPEG emblem: " + name);
    assert.deepEqual(image.slice(1, 5).map(Number), [x, y, extent, extent]);
    const bytes = Buffer.from(image[5], "base64");
    assert.equal(bytes.toString("base64"), image[5]);
    assert.deepEqual([...bytes.subarray(0, 3)], [255, 216, 255]);
    assert.deepEqual([...bytes.subarray(-2)], [255, 217]);
    const digest = createHash("sha256").update(bytes).digest("hex");
    assert.equal(digest, compact ? compactMark : fullMark, name);
    assert.doesNotMatch(source, /<(?:script|foreignObject)\b/i);
  }
  const apple = await readFile(new URL("../client/public/apple-touch-icon.png", import.meta.url));
  assert.equal(apple.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.equal(apple.readUInt32BE(16), 180);
  assert.equal(apple.readUInt32BE(20), 180);
  assert.equal(createHash("sha256").update(apple).digest("hex"), "56171c0669a205b9f54027e1e461209d8a3313a897c450a05403e86e8a1a4486");
});
