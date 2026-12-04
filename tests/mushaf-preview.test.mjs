import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const pages = JSON.parse(readFileSync(new URL("../client/src/data/warsh-mushaf-pages.json", import.meta.url), "utf8"));
const component = readFileSync(new URL("../client/src/components/MushafPreviewButton.tsx", import.meta.url), "utf8");
const uploader = readFileSync(new URL("../scripts/upload_warsh_mushaf.py", import.meta.url), "utf8");
const envExample = readFileSync(new URL("../.env.example", import.meta.url), "utf8");
const uploadDocs = readFileSync(new URL("../docs/warsh-mushaf-r2-upload.md", import.meta.url), "utf8");
const individual = readFileSync(new URL("../client/src/pages/Memorization.tsx", import.meta.url), "utf8");
const group = readFileSync(new URL("../client/src/components/GroupMemorizationEntry.tsx", import.meta.url), "utf8");

test("Warsh page index is structurally bounded and monotone", () => {
  assert.equal(pages.riwayah, "warsh");
  assert.equal(pages.totalPages, 604);
  assert.equal(Object.keys(pages.pages).length, 114);

  const mappedPages = new Set();
  for (const ayahs of Object.values(pages.pages)) {
    const ayahNumbers = Object.keys(ayahs).map(Number);
    assert.deepEqual(
      ayahNumbers,
      Array.from({ length: ayahNumbers.length }, (_, index) => index + 1),
    );
    let previousPage = 0;
    for (const page of Object.values(ayahs)) {
      assert.ok(Number.isInteger(page) && page >= 1 && page <= pages.totalPages);
      assert.ok(page >= previousPage);
      previousPage = page;
      mappedPages.add(page);
    }
  }
  assert.equal(mappedPages.size, pages.totalPages);
});

test("uploader targets only the original R2 bucket and verifies copied and public files", () => {
  assert.match(uploader, /BUCKET_NAME = "quranos-mushaf"/);
  assert.match(uploader, /R2_OBJECT_PREFIX = "مصحف"/);
  assert.ok(uploader.includes('target_name = f"Ahzeb_01-60-page-{number:05d}.jpg"'));
  assert.match(uploader, /quote\(page_key, safe=/);
  assert.match(uploader, /PUBLIC_BASE_URL = "https:\/\/pub-f4dd42c19b884b97bccf077342520153\.r2\.dev"/);
  assert.match(uploader, /S3_ACCOUNT_ID = "dc416da03e634ac11b89971ac6ce9b62"/);
  assert.doesNotMatch(uploader, /quranos-mushaf2026|R2_BUCKET_NAME|R2_PUBLIC_BASE_URL|R2_ACCOUNT_ID/);
  assert.match(uploader, /sha256_file\(target\) != source_digest/);
  assert.match(uploader, /remote_sha != digest/);
  assert.match(uploader, /publicVerificationPassed/);
  assert.match(envExample, /R2_SECRET_ACCESS_KEY=\s*$/m);
  assert.match(uploadDocs, /git check-ignore -v \.env/);
  assert.match(uploadDocs, /public HEAD requests for every page and the manifest/);
});

test("mushaf preview maps indexed Quran pages to individual R2 JPEGs", () => {
  assert.match(component, /Ahzeb_01-60-page-/);
  assert.match(component, /padStart\(5, "0"\)/);
  assert.match(component, /R2_OBJECT_PREFIX = "%D9%85%D8%B5%D8%AD%D9%81"/);
  assert.match(component, /PUBLIC_BASE_URL = "https:\/\/pub-f4dd42c19b884b97bccf077342520153\.r2\.dev"/);
  assert.match(component, /TOTAL_PAGES = pageIndex\.totalPages/);
  assert.match(component, /<img/);
  assert.doesNotMatch(component, /<iframe/);
  assert.doesNotMatch(component, /get-item\/2790112/);
  assert.match(component, /بتوسط البدل/);
  assert.match(component, /onError=\{handleImageError\}/);
  assert.doesNotMatch(component, /AlignedWarshPage|edition|مجمع الملك فهد/);
});

test("mushaf preview supports page navigation, jump, and neighbor preloading", () => {
  assert.match(component, /goToPage\(currentPage - 1\)/);
  assert.match(component, /goToPage\(currentPage \+ 1\)/);
  assert.match(component, /الانتقال إلى صفحة محددة/);
  assert.match(component, /new Image\(\)/);
  assert.match(component, /preloadedPages/);
  assert.match(component, /visitedPages/);
});

test("individual and group memorization keep the shared mushaf preview", () => {
  assert.match(individual, /MushafPreviewButton/);
  assert.match(group, /MushafPreviewButton/);
  assert.match(component, /ayahStart/);
  assert.match(component, /ayahEnd/);
  assert.match(individual, /notes=\{draft\.notes\}/);
  assert.match(group, /notes=\{entry\.notes\}/);
  assert.match(component, /onNotesChange/);
  assert.match(component, /onPointerDown=\{beginStroke\}/);
});
