import {
  checkedRegion,
  MAX_PAGE_PIXELS,
  cropPaperImage,
  type PaperCandidate,
  type PaperField,
  type PaperRegion,
  prepareOcrCrop,
  reviewedCandidateValue,
} from "./paper-local-scan";
import { extractInk, type InkLine, type Reading, type ReadingMode, unreadable } from "./paper-ink";
import { isPaperWebAvailable } from "./paper-web-only";

import { findRegistrationLayout } from "./registration-layout";
import { extractWriting, hasPhoto } from "./registration-ink";

export type FieldRequest = { region: PaperRegion; field: PaperField; ink?: InkLine | null };
export const isContact = (field: PaperField) =>
  field === "guardianPhone" || field === "birthDate" || field === "guardianEmail" ||
  field === "educationYear" || field === "startDate";
export async function readInk(image: Blob, region: PaperRegion) {
  const crop = await prepareOcrCrop(await cropPaperImage(image, region));
  const b = await createImageBitmap(crop);
  const c = document.createElement("canvas");
  try {
    c.width = b.width;
    c.height = b.height;
    const ctx = c.getContext("2d", { alpha: false });
    if (!ctx) throw Error("invalid_canvas");
    ctx.drawImage(b, 0, 0);
    return extractInk(ctx.getImageData(0, 0, b.width, b.height).data, b.width, b.height);
  } finally {
    b.close();
    c.width = 0;
    c.height = 0;
  }
}
function paddedLine(line: InkLine) {
  const { width, height } = line;
  const c = document.createElement("canvas");
  c.width = width + 32;
  c.height = height + 32;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, c.width, c.height);
  const pixels = ctx.createImageData(width, height);
  for (let i = 0; i < line.gray.length; i++) {
    pixels.data.fill(line.gray[i], i * 4, i * 4 + 3);
    pixels.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(pixels, 16, 16);
  return c;
}
function deadline<T>(job: Promise<T>, ms: number, signal?: AbortSignal): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  let abort: () => void;
  return Promise.race([
    job,
    new Promise<never>((_, reject) => {
      abort = () => reject(Error("ocr_cancelled"));
      timer = setTimeout(() => reject(Error("ocr_timeout")), ms);
      if (signal?.aborted) abort();
      else signal?.addEventListener("abort", abort, { once: true });
    }),
  ]).finally(() => {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  });
}

export async function readRegistrationFields(
  image: Blob,
  requests: FieldRequest[],
  mode: ReadingMode,
  onProgress?: (done: number, total: number, candidates?: PaperCandidate[]) => void,
  signal?: AbortSignal,
): Promise<PaperCandidate[]> {
  if (!isPaperWebAvailable() || !requests.length || requests.length > 12 ||
      new Set(requests.map(r => r.field)).size !== requests.length) {
    throw Error("invalid_registration_read");
  }
  let arabic: Worker | undefined;
  let latin: import("tesseract.js").Worker | undefined;
  let disposed = false;
  const failures = new Set<string>();
  const results: PaperCandidate[] = [];
  const modelFor = (line: InkLine, field: PaperField) => {
    if (mode === "latin" || field === "guardianEmail") return "latin";
    if (line.onRule && field === "guardianRelation") return "relation";
    if (!isContact(field)) return mode;
    if (!line.onRule) return "latin";
    if (field === "educationYear" && line.width > 2 * line.height) return mode;
    return "numeric";
  };
  async function recognize(line: InkLine, field: PaperField): Promise<Reading> {
    const model = modelFor(line, field);
    if (model !== "latin") {
      if (failures.has(model)) throw Error("reader_unavailable");
      arabic ??= new Worker(new URL("./paper-arabic.worker.ts", import.meta.url), { type: "module" });
      const worker = arabic;
      return deadline(
        new Promise<Reading>((resolve, reject) => {
          worker.onmessage = ({ data }) => data.error ? reject(Error("reader_unavailable")) : resolve(data);
          worker.onerror = () => reject(Error("reader_unavailable"));
          const checkName = line.onRule && ["firstName", "lastName", "guardianName"].includes(field);
          worker.postMessage({ line, mode, numeric: model === "numeric", relation: model === "relation", checkName },
            [line.gray.buffer, line.binary.buffer]);
        }),
        60000,
        signal,
      );
    }
    // Separate English and French from Arabic. Never infer an e-mail address
    // from an Arabic name or rewrite a character to make it pass validation.
    const { createWorker, PSM } = await import("tesseract.js");
    if (!latin) {
      let expired = false;
      const init = createWorker(mode === "latin" ? ["eng", "fra"] : ["eng"], 1, {
        workerPath: "/paper-ocr-assets/worker.min.js",
        corePath: "/paper-ocr-assets/core",
        langPath: "/paper-ocr-assets/lang",
        workerBlobURL: false,
        cacheMethod: "none",
        gzip: true,
        logger: () => undefined,
      }).then(async (worker) => {
        if (disposed || expired || signal?.aborted) {
          await worker.terminate();
          throw Error("ocr_cancelled");
        }
        return worker;
      });
      try {
        latin = await deadline(init, 60000, signal);
      } catch (error) {
        expired = true;
        throw error;
      }
    }
    const c = paddedLine(line);
    try {
      const digits = isContact(field) && field !== "guardianEmail";
      await deadline(
        latin.setParameters({
          tessedit_pageseg_mode: PSM.SINGLE_LINE,
          tessedit_char_whitelist: digits ? "0123456789+-/. ()" : "",
        }),
        10000,
        signal,
      );
      const { data } = await deadline(latin.recognize(c), 45000, signal);
      const text = data.text.trim().replace(/\s+/g, " ");
      if (!(data.confidence >= 55) || !reviewedCandidateValue(field, text)) return unreadable;
      if (
        mode === "latin" && !isContact(field) && !/^[\p{Script=Latin}][\p{Script=Latin} .’'-]+$/u.test(text)
      ) return unreadable;
      return { text, confidence: data.confidence };
    } finally {
      c.width = 0;
      c.height = 0;
    }
  }
  try {
    for (const { field, region, ink } of requests) {
      signal?.throwIfAborted();
      const r = checkedRegion(region);
      // A tiny field from a low-resolution scan must not discard the rest.
      const line = ink !== undefined ? ink : await readInk(image, r).catch((error) => {
        if (error instanceof Error && error.message === "crop_too_small") return null;
        throw error;
      });
      signal?.throwIfAborted();
      let result = unreadable;
      if (line) {
        try {
          result = await recognize(line, field);
        } catch {
          signal?.throwIfAborted();
          if (modelFor(line, field) !== "latin") {
            arabic?.terminate();
            arabic = undefined;
            failures.add(modelFor(line, field));
          } else {
            await latin?.terminate();
            latin = undefined;
          }
          results.push({ field, region: r, ...unreadable, hasInk: true, unavailable: true });
          onProgress?.(results.length, requests.length, results.slice());
          continue;
        }
      }
      results.push({ field, ...result, region: r, hasInk: !!line });
      onProgress?.(results.length, requests.length, results.slice());
    }
    return results;
  } finally {
    disposed = true;
    arabic?.terminate();
    await latin?.terminate();
  }
}

export type PageReading = {
  candidates: PaperCandidate[];
  photo: Blob | null;
  mode: ReadingMode;
  kind: "smart" | "compact";
};

// Decode the page once. No title or signature is ever sent to a line model,
// and an absent line never incurs a network request for the OCR weights.
export async function readRegistrationPage(
  image: Blob,
  mode: ReadingMode | undefined,
  onProgress: (done: number, total: number, candidates?: PaperCandidate[]) => void,
  signal: AbortSignal,
): Promise<PageReading> {
  if (!isPaperWebAvailable()) throw Error("web_only");
  signal.throwIfAborted();
  const bitmap = await createImageBitmap(image);
  const canvas = document.createElement("canvas");
  const requests: FieldRequest[] = [];
  let photoRegion: PaperRegion | undefined;
  let kind: PageReading["kind"];
  let style: ReadingMode;
  try {
    signal.throwIfAborted();
    const { width, height } = bitmap;
    if (width * height > MAX_PAGE_PIXELS + 6000) throw Error("invalid_page");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw Error("invalid_canvas");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0);
    const pixels = ctx.getImageData(0, 0, width, height).data;
    const layout = findRegistrationLayout(pixels, width, height);
    if (!layout) throw Error("registration_layout_unknown");
    kind = layout.kind;
    style = mode ?? (layout.rtl ? "handwriting" : "latin");
    for (const [key, box] of Object.entries(layout.boxes)) {
      const ink = extractWriting(pixels, width, height, box);
      const region = { ...box.region };
      if (ink?.onRule) {
        const bottom = box.rule.y + Math.max(box.rule.left * box.rule.slope, box.rule.right * box.rule.slope);
        region.height = Math.min(1, (bottom + box.above * .64) / height) - region.y;
      }
      requests.push({ field: key as PaperField, region, ink });
    }
    if (layout.photo && hasPhoto(pixels, width, height, layout.photo)) photoRegion = layout.photo;
  } finally {
    bitmap.close();
    canvas.width = canvas.height = 0;
  }
  signal.throwIfAborted();
  onProgress(0, requests.length);
  const candidates = await readRegistrationFields(image, requests, style, onProgress, signal);
  signal.throwIfAborted();
  const photo = photoRegion ? await cropPaperImage(image, photoRegion).catch(() => null) : null;
  signal.throwIfAborted();
  return { candidates, photo, mode: style, kind };
}
