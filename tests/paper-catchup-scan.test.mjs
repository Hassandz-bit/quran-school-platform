import test from "node:test";
import assert from "node:assert/strict";
import {
  alignFollowup,
  MARKERS,
  sheetBits,
  bitPoint,
  signaturePoint,
  readFollowupPixels,
} from "../client/src/lib/paper-followup.ts";
import { paperCatchupAttemptValid } from "../client/src/lib/paper-hifz-catchup.ts";
import {
  fingerprintBits,
  fingerprintPoint,
  supplementSignature,
  supplementPages,
  readSupplement,
  cells,
  rowY,
} from "../client/src/lib/paper-catchup-scan.ts";

const sheet = {
  id: "1f3c82d4-9042-4c61-b698-a0c4ec51a9d2",
  date: "2026-12-14",
  roster: [{ id: "a", name: "طالب" }],
};
const records = Array.from({ length: 9 }, (_, i) => ({
  id: "f12ce190-9042-4c61-b698-a0c4ec51a9d" + i,
  studentId: "a",
  sessionType: "new_hifz",
  recordDate: "2026-12-01",
  createdAt: "2026-12-01T12:00Z",
  surahNumber: 2,
  ayahStart: i * 10 + 1,
  ayahEnd: i * 10 + 10,
  recitationResult: "not_memorized",
  rating: 1,
}));
const ctx = { records, targets: [], absences: [] };
function image(page) {
  const width = 1600,
    height = 1130,
    data = new Uint8ClampedArray(width * height * 4).fill(255);
  const fill = (x, y, r = 4) => {
    for (let j = y - r; j <= y + r; j++)
      for (let i = x - r; i <= x + r; i++) data.fill(0, 4 * (j * width + i), 4 * (j * width + i) + 3);
  };
  for (const [x, y] of MARKERS) fill(x, y, 12);
  const bits = (b, point) =>
    b.forEach((v, i) => {
      if (v) {
        const { x, y } = point(i);
        fill(x, y);
      }
    });
  bits(sheetBits(sheet.id), bitPoint);
  if (page) {
    bits(supplementSignature, signaturePoint);
    bits(fingerprintBits(page.fingerprint), fingerprintPoint);
  }
  return { width, height, data, fill };
}
test("H1 binds each eight-line page to the ordered roster, source and remaining bounds", async () => {
  const pages = await supplementPages(sheet, ctx);
  assert.deepEqual(
    pages.map((p) => p.rows.length),
    [8, 1],
  );
  assert.equal(pages[0].rows[0].days, 1);
  assert.notEqual(pages[0].fingerprint, pages[1].fingerprint);
  const p = image(pages[0]);
  assert.deepEqual(readSupplement(p, pages).attempts, []);
  assert.throws(() => readSupplement(p, [pages[1]]), /stale_page/);
  assert.throws(() => readSupplement(image(), pages), /wrong_layout/);
  assert.throws(() => readFollowupPixels(p, sheet), /layout/);
  assert.throws(() => readSupplement(p, [{ ...pages[0], sheetId: records[0].id }]), /other_sheet/);
  const changed = await supplementPages(sheet, {
    ...ctx,
    records: [
      ...records,
      {
        ...records[0],
        id: "later",
        recordDate: "2026-12-13",
        rating: 4,
        recitationResult: "memorized",
        ayahEnd: 3,
      },
    ],
  });
  assert.equal(changed[0].rows[0].start, 4);
  assert.throws(() => readSupplement(p, changed), /stale_page/);
});
test("H1 never expands uncertain marks to a full passage or silently fills a rating", async () => {
  const pages = await supplementPages(sheet, ctx),
    p = image(pages[0]);
  p.fill(cells.full, rowY(0), 11);
  p.fill(cells.grade, rowY(1), 5);
  p.fill(cells.full, rowY(2), 11);
  p.fill(cells.end[1], rowY(2), 5);
  p.fill(cells.errors[1], rowY(3), 6);
  const entries = readSupplement(p, pages).attempts.map((r) => r.attempt);
  assert.deepEqual(
    entries.map((a) => [a.start, a.end, a.mark, a.errors]),
    [
      [1, 10, "", 0],
      [0, 0, "", 0],
      [0, 0, "", 0],
      [0, 0, "", -1],
    ],
  );
  for (const a of entries) assert.equal(paperCatchupAttemptValid(a, sheet.date), false);
  const valid = { ...entries[0], mark: "4" };
  assert.ok(paperCatchupAttemptValid(valid, sheet.date));
  assert.equal(paperCatchupAttemptValid({ ...valid, surah: 112, end: 5 }, sheet.date), false);
  assert.equal(paperCatchupAttemptValid({ ...valid, surah: 2, end: 286 }, sheet.date), false);
});
test("projective alignment maps the centre of a trapezoid to the intersection of its diagonals", () => {
  const p = image();
  p.data.fill(255);
  for (const [x, y] of [
    [70, 50],
    [1530, 50],
    [25, 1090],
    [1575, 1090],
  ])
    p.fill(x, y, 12);
  const center = alignFollowup(p).map(800, 565);
  assert.ok(Math.abs(center.x - 800) < 1 && Math.abs(center.y - (50 + (1040 * 1460) / 3010)) < 1);
});
