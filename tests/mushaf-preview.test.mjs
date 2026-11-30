import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const pages = JSON.parse(readFileSync(new URL("../client/src/data/warsh-mushaf-pages.json", import.meta.url), "utf8"));
const component = readFileSync(new URL("../client/src/components/MushafPreviewButton.tsx", import.meta.url), "utf8");
const individual = readFileSync(new URL("../client/src/pages/Memorization.tsx", import.meta.url), "utf8");
const group = readFileSync(new URL("../client/src/components/GroupMemorizationEntry.tsx", import.meta.url), "utf8");

test("Warsh page index is complete and resolves verse ranges exactly", () => {
  assert.equal(pages.riwayah, "warsh");
  assert.equal(pages.totalPages, 604);
  assert.equal(pages.pages["1"]["1"], 1);
  assert.equal(pages.pages["2"]["255"], 42);
  assert.equal(pages.pages["35"]["19"], 437);
  assert.equal(pages.pages["114"]["6"], 604);
});

test("mushaf preview maps indexed Quran pages to individual R2 JPEGs", () => {
  assert.match(component, /page-.*padStart\(3, "0"\).*jpg/);
  assert.match(component, /VITE_R2_PUBLIC_BASE_URL/);
  assert.match(component, /TOTAL_PAGES = 604/);
  assert.match(component, /<img/);
  assert.doesNotMatch(component, /<iframe/);
  assert.doesNotMatch(component, /get-item\/2790112/);
  assert.match(component, /بتوسط البدل/);
  assert.match(component, /onError=\{handleImageError\}/);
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
});
