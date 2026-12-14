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

  assert.match(login, /src="\/pwa-icon-192\.svg\?v=3d-1"/);
  assert.match(login, /منظومة إدارة المدارس القرآنية/);
  assert.match(login, /تنظيم • تعليم • متابعة • إتقان/);
  assert.doesNotMatch(login, /منصة المدرسة القرآنية الذكية/);

  assert.match(shell, /<SchoolIdentity name=\{schoolName \?\? fallbackSchoolName\} logoUrl=\{logoUrl\}/);
  assert.match(shell, /Quran/);
  assert.match(shell, /text-\[#DAAF37\]/);

  assert.match(parentShell, /src="\/pwa-icon-192\.svg"/);
  assert.match(parentShell, /<SchoolIdentity name=\{schoolName\} logoUrl=\{schoolLogoUrl\}/);
  assert.match(locale, /"brand\.school": "منظومة إدارة المدارس القرآنية"/);
  assert.match(locale, /"brand\.school": "Quran School Management System"/);
});

test("active icons contain the approved 3D emblem with safe maskable geometry", async () => {
  const { createHash } = await import("node:crypto");
  const variants = [
    ["pwa-icon.svg", 512, 0, 512],
    ["pwa-icon-192.svg", 192, 0, 512],
    ["pwa-icon-maskable.svg", 512, 96, 320],
  ];
  const approvedImage = "e030e672efd729cc2171eaad5909e9e1f2c5dd0a452b7186391745ca45b203bf";
  for (const [name, size, inset, extent] of variants) {
    const source = await read("client/public/" + name);
    assert.ok(source.includes('width="' + size + '" height="' + size + '" viewBox="0 0 512 512"'));
    assert.match(source, /aria-label="QuranOS"/);
    assert.match(source, /<rect width="512" height="512" fill="#fafafa"\/>/);
    const image = source.match(/<image x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)" href="data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})"\/>/);
    assert.ok(image, "Expected a self-contained JPEG emblem: " + name);
    assert.deepEqual(image.slice(1, 5).map(Number), [inset, inset, extent, extent]);
    const bytes = Buffer.from(image[5], "base64");
    assert.equal(bytes.toString("base64"), image[5]);
    assert.deepEqual([...bytes.subarray(0, 3)], [255, 216, 255]);
    assert.deepEqual([...bytes.subarray(-2)], [255, 217]);
    const digest = createHash("sha256").update(bytes).digest("hex");
    assert.equal(digest, approvedImage, "All variants must share the same emblem");
    assert.doesNotMatch(source, /<(?:script|foreignObject)\b/i);
  }
  const apple = await readFile(new URL("../client/public/apple-touch-icon.png", import.meta.url));
  assert.equal(apple.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.equal(apple.readUInt32BE(16), 180);
  assert.equal(apple.readUInt32BE(20), 180);
});
