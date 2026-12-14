import {
  alignFollowup,
  decodeSheetId,
  digestFollowup,
  signaturePoint,
  withFollowupPixels,
  type PaperSheet,
  type Pixels,
} from "./paper-followup.ts";
import { readLevel } from "./followup-digits.ts";
import {
  paperCatchupCandidates,
  paperCatchupDays,
  type PaperCatchupContext,
  type PaperCatchupAttempt,
} from "./paper-hifz-catchup.ts";

export const supplementSignature = [0, 1, 0, 0, 1, 1] as const;
export const fingerprintPoint = (i: number) => ({ x: 612 + (i % 20) * 13, y: 51 + Math.floor(i / 20) * 13 });
export const rowY = (i: number) => 319 + i * 89;
export const cells = { grade: 420, full: 876, start: [693, 749, 805], end: [510, 566, 622], errors: [287, 343] };
export type SupplementRow = Pick<
  PaperCatchupAttempt,
  "sourceId" | "sourceKind" | "sourceDate" | "surah" | "start" | "end"
> & { studentId: string; name: string; days: number };
export type SupplementPage = { sheetId: string; page: number; fingerprint: string; rows: SupplementRow[] };
export type ArchiveScan = Omit<SupplementPage, "rows"> & { digest: string; jpeg: string };
export type SupplementReading = {
  page: SupplementPage;
  attempts: { studentId: string; attempt: PaperCatchupAttempt }[];
};
export async function supplementPages(sheet: PaperSheet, context: PaperCatchupContext): Promise<SupplementPage[]> {
  const entries = sheet.roster.flatMap(({ id, name }) => {
    const candidates = paperCatchupCandidates(context, id, sheet.date);
    const days = paperCatchupDays(candidates);
    return candidates.flatMap((item) =>
      item.remaining.map((range) => ({
        studentId: id,
        name,
        days,
        sourceId: item.sourceId,
        sourceKind: item.sourceKind,
        sourceDate: item.date,
        surah: item.surahNumber,
        ...range,
      })),
    );
  });
  const pages: SupplementPage[] = [];
  for (let offset = 0; offset < entries.length; offset += 8) {
    const rows = entries.slice(offset, offset + 8),
      page = pages.length + 1;
    const encoded = JSON.stringify(["QOS-H1", sheet.id, sheet.date, page, rows]);
    const fingerprint = (await digestFollowup(new Blob([encoded]))).slice(0, 20);
    pages.push({ sheetId: sheet.id, page, fingerprint, rows });
  }
  return pages;
}
export function fingerprintBits(s: string) {
  return [...s].flatMap((c) => [3, 2, 1, 0].map((b) => (parseInt(c, 16) >> b) & 1));
}
type Alignment = ReturnType<typeof alignFollowup>;
function readCell(p: Pixels, align: Alignment, x: number, y: number, digit = true) {
  const w = 42,
    h = 60,
    grey = new Uint8Array(w * h);
  let sum = 0;
  for (let i = 0; i < grey.length; i++) {
    const q = align.map(x + (i % w) - w / 2, y + Math.floor(i / w) - h / 2);
    const j = (Math.round(q.y) * p.width + Math.round(q.x)) * 4;
    grey[i] = (p.data[j] * 77 + p.data[j + 1] * 150 + p.data[j + 2] * 29) >> 8;
    sum += grey[i];
  }
  const threshold = Math.min(192, (0.72 * sum) / grey.length);
  const ink = grey.map((v) => (v < threshold ? 1 : 0));
  if (ink.reduce((a, b) => a + b, 0) < 8) return "";
  return readLevel(ink, w, h, digit) || "?";
}
export function readSupplement(p: Pixels, pages: SupplementPage[]): SupplementReading {
  const alignment = alignFollowup(p),
    { sample } = alignment;
  const id = decodeSheetId(sample);
  if (!pages.length || id !== pages[0].sheetId.toLowerCase()) throw Error("other_sheet");
  if (
    !supplementSignature.every((b, i) => {
      const q = signaturePoint(i);
      return b ? sample(q.x, q.y, 3) > 0.7 : sample(q.x, q.y, 3) < 0.15;
    })
  )
    throw Error("wrong_layout");
  const scores = Array.from({ length: 80 }, (_, i) => {
    const q = fingerprintPoint(i);
    return sample(q.x, q.y, 3);
  });
  const page = pages.find(
    (pg) =>
      pg.sheetId.toLowerCase() === id &&
      fingerprintBits(pg.fingerprint).every((b, i) => (b ? scores[i] > 0.7 : scores[i] < 0.15)),
  );
  if (!page) throw Error("stale_page");
  const attempts: SupplementReading["attempts"] = [];
  for (const [index, row] of page.rows.entries()) {
    const y = rowY(index),
      full = sample(cells.full, y, 10);
    const digits = (xs: number[]) =>
      xs
        .map((x) => readCell(p, alignment, x, y) || " ")
        .join("")
        .trim();
    const first = digits(cells.start),
      last = digits(cells.end),
      mistakes = digits(cells.errors);
    const mark = readCell(p, alignment, cells.grade, y, false);
    if (!first && !last && !mistakes && full < 0.1 && !mark) continue;
    const complete = full >= 0.35 && !first && !last;
    const number = (s: string) => (/^\d+$/.test(s) ? Number(s) : 0);
    // Never silently expand a faint or ambiguous range to the whole assignment.
    const start = complete ? row.start : full < 0.1 ? number(first) : 0;
    const end = complete ? row.end : full < 0.1 ? number(last) : 0;
    const errors = mistakes && !/^\d+$/.test(mistakes) ? -1 : number(mistakes);
    const { studentId, sourceId, sourceKind, sourceDate, surah } = row;
    attempts.push({
      studentId,
      attempt: {
        sourceId,
        sourceKind,
        sourceDate,
        surah,
        start: start >= row.start && start <= row.end ? start : 0,
        end: end >= row.start && end <= row.end ? end : 0,
        mark: /^([1-5]|fail)$/.test(mark) ? mark : "",
        errors,
        notes: "",
        scanPage: page.page,
        scanRow: index + 1,
      },
    });
  }
  return { page, attempts };
}
export async function scanSupplement(image: Blob, pages: SupplementPage[]) {
  let failure: unknown;
  for (const rotation of [0, 1, 2, 3]) {
    try {
      const reading = await withFollowupPixels(image, rotation, (p) => readSupplement(p, pages));
      return { ...reading, rotation };
    } catch (e) {
      if (e instanceof Error && e.message === "stale_page") throw e;
      failure ??= e;
    }
  }
  throw failure;
}
export async function archiveScan(
  source: Blob,
  rotation: number,
  ref: Pick<SupplementPage, "sheetId" | "page" | "fingerprint">,
): Promise<ArchiveScan> {
  const blob = await withFollowupPixels(source, rotation, (p) => {
    const canvas = document.createElement("canvas");
    canvas.width = p.width;
    canvas.height = p.height;
    canvas.getContext("2d")!.putImageData(p, 0, 0);
    return new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) => (b && b.size <= 1572864 ? resolve(b) : reject(Error("archive_size"))),
        "image/jpeg",
        0.86,
      ),
    );
  });
  const jpeg = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(Error("read"));
    reader.readAsDataURL(blob);
  });
  return {
    sheetId: ref.sheetId,
    page: ref.page,
    fingerprint: ref.fingerprint,
    digest: await digestFollowup(blob),
    jpeg,
  };
}
export async function checkedJpeg(scan: Pick<ArchiveScan, "jpeg" | "digest">) {
  const bytes = Uint8Array.from(atob(scan.jpeg), (c) => c.charCodeAt(0));
  const file = new Blob([bytes], { type: "image/jpeg" });
  if ((await digestFollowup(file)) !== scan.digest) throw Error("archive_digest");
  return file;
}
