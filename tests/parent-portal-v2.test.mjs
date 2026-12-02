import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const page = readFileSync(new URL("../client/src/pages/ParentStudent.tsx", import.meta.url), "utf8");
const mushaf = readFileSync(new URL("../client/src/components/MushafPreviewButton.tsx", import.meta.url), "utf8");
test("parent portal exposes daily, attendance, Quran, finance and notification navigation", () => {
  for (const label of ["محصلة اليوم", "الحضور والغيابات", "الحفظ والمراجعة", "المستحقات", "الإشعارات"]) assert.ok(page.includes(label));
  assert.match(page, /aria-pressed/);
  assert.match(page, /\/parent\/notifications/);
});
test("parent Quran view reuses Warsh preview and does not edit grades", () => {
  assert.match(page, /<MushafPreviewButton/);
  assert.match(page, /focusWords/);
  assert.doesNotMatch(page, /saveMemorization|updateMemorization/);
  assert.match(mushaf, /showHighlight/);
  assert.match(mushaf, /rating >= 1 && rating <= 5/);
});
test("sibling selection retains guardian-scoped loading and ignores obsolete requests", () => {
  assert.match(page, /listMyGuardianStudents\(/);
  assert.match(page, /requestVersion\.current/);
  assert.match(page, /student\?\.studentId !== studentId/);
});
