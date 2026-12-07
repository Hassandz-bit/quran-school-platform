import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const page = readFileSync(new URL("../client/src/pages/ParentStudent.tsx", import.meta.url), "utf8");
const shell = readFileSync(new URL("../client/src/components/ParentShell.tsx", import.meta.url), "utf8");
const mushaf = readFileSync(new URL("../client/src/components/MushafPreviewButton.tsx", import.meta.url), "utf8");
test("parent portal keeps child sections in a collapsible shell navigation", () => {
  for (const label of ["محصلة اليوم", "الحضور والانضباط", "الملخص الذكي", "حفظ الجديد", "التسميع الجديد", "المراجعة", "التقييمات", "خريطة التقييم القرآني", "التكليفات", "المسار الدراسي", "المستحقات"]) assert.ok(shell.includes(label));
  assert.match(shell, /<header className="sticky top-0[^"]*md:h-20/);
  assert.match(shell, /fixed bottom-0 top-20/);
  assert.match(shell, /<PortalHeading portal=\{t\("parent.title"\)\} windowLabel=\{currentWindowLabel\}/);
  assert.match(shell, /aria-controls="parent-desktop-nav"/);
  assert.match(shell, /aria-expanded=\{expanded\}/);
  assert.match(shell, /md:mr-64/);
  assert.match(shell, /md:mr-20/);
  assert.match(shell, /grid-cols-4/);
  assert.match(shell, /toggleExpanded/);
  assert.match(shell, /drawerOpen/);
  assert.match(shell, /\/parent\/notifications/);
  assert.match(page, /useParentNavigation/);
});
test("parent Quran view reuses Warsh preview and does not edit grades", () => {
  assert.match(page, /<MushafPreviewButton/);
  assert.match(page, /focusWords/);
  assert.doesNotMatch(page, /saveMemorization|updateMemorization/);
  assert.match(mushaf, /pageImageUrl\(currentPage\)/);
  assert.doesNotMatch(mushaf, /AlignedWarshPage|مجمع الملك فهد/);
});
test("sibling selection retains guardian-scoped loading and ignores obsolete requests", () => {
  assert.match(page, /listMyGuardianStudents\(/);
  assert.match(page, /requestVersion\.current/);
  assert.match(page, /student\?\.studentId !== studentId/);
});

test("mobile Quran units keep details outside the numbered grid", () => {
  assert.match(page, /grid grid-cols-5 gap-1.5 sm:grid-cols-10/);
  assert.match(page, /aria-pressed=\{active\}/);
  assert.match(page, /setSelectedUnit\(active \? null/);
  assert.match(page, /ref=\{unitDetailsRef\}/);
  assert.doesNotMatch(page, /<details key=\{number\}/);
});
test("Mushaf reader escapes the shell stacking context and locks background scrolling", () => {
  assert.match(mushaf, /createPortal\(/);
  assert.match(mushaf, /document\.body\)\}/);
  assert.match(mushaf, /document\.body\.style\.overflow = "hidden"/);
  assert.match(mushaf, /quranos-mushaf-reader min-h-0/);
  assert.match(mushaf, /data-mushaf-close/);
});
test("mobile shell allows bottom navigation labels to wrap", () => {
  assert.match(shell, /max-w-full whitespace-normal text-center break-words/);
  assert.match(shell, /pb-\[calc\(7rem\+env\(safe-area-inset-bottom\)\)\]/);
});

test("guardian sections isolate record types, attendance, summaries and assignments", () => {
  assert.match(page, /sessionType === "new_hifz"\) return "hifz"/);
  assert.match(page, /sessionType === "new_memorization"\) return "recitation"/);
  assert.match(page, /sessionType === "near_revision" \|\| sessionType === "distant_revision"\) return "revision"/);
  assert.match(page, /parentRecordSection\(r.sessionType\) === tab/);
  assert.match(page, /attendance=\{null\} memorization=\{data.memorizationRecords\}/);
  assert.match(page, /attendance=\{data.attendanceRecords\} memorization=\{null\}/);
  assert.match(page, /tab === "assignments"/);
  assert.match(page, /mode === "map"/);
  assert.doesNotMatch(page, /hidden=\{tab !== "quran"\}/);
});
