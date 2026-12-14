import { describe, expect, test, vi } from "vitest";
import {
  boundedPaperScale,
  checkedRegion,
  estimatePaperSkew,
  MAX_PAGE_PIXELS,
  paperPageDigest,
  reviewedCandidateValue,
} from "@/lib/paper-local-scan";
import { isPaperWebAvailable } from "@/lib/paper-web-only";
const { platform, native } = vi.hoisted(() => ({ platform: vi.fn(), native: vi.fn() }));
vi.mock("@capacitor/core", () => ({ Capacitor: { getPlatform: platform, isNativePlatform: native } }));
describe("web-only paper scan constraints", () => {
  test("Android and iOS native apps never mount the paper scan feature", () => {
    platform.mockReturnValue("android");
    native.mockReturnValue(true);
    expect(isPaperWebAvailable()).toBe(false);
    platform.mockReturnValue("ios");
    expect(isPaperWebAvailable()).toBe(false);
    platform.mockReturnValue("web");
    native.mockReturnValue(false);
    expect(isPaperWebAvailable()).toBe(true);
  });
  test("enforces safe normalized crop and bounded page pixels", () => {
    expect(checkedRegion({ x: .2, y: .3, width: .4, height: .5 })).toEqual({
      x: .2,
      y: .3,
      width: .4,
      height: .5,
    });
    expect(() => checkedRegion({ x: .8, y: .3, width: .4, height: .5 })).toThrow();
    expect(() => checkedRegion({ x: NaN, y: 0, width: .2, height: .2 })).toThrow();
    expect(() => boundedPaperScale(100000, 800)).toThrow();
    const s = boundedPaperScale(595, 842);
    expect(595 * 842 * s * s).toBeLessThanOrEqual(MAX_PAGE_PIXELS + .001);
  });
  test("single page keeps old key; multi-page keys remain distinct and repeatable", async () => {
    const digest = "a".repeat(64);
    expect(await paperPageDigest(digest, 1, 1)).toBe(digest);
    const first = await paperPageDigest(digest, 1, 2), second = await paperPageDigest(digest, 2, 2);
    expect(first).not.toBe(second);
    expect(await paperPageDigest(digest, 2, 2)).toBe(second);
    await expect(paperPageDigest(digest, 31, 31)).rejects.toThrow();
  });
  test("OCR results require valid dates, numbers and emails; no silent name guessing", () => {
    expect(reviewedCandidateValue("birthDate", "٠٣/٠٢/٢٠١٤")).toBe("2014-02-03");
    expect(reviewedCandidateValue("birthDate", "31/02/2014")).toBe("");
    expect(reviewedCandidateValue("guardianEmail", "wrong@")).toBe("");
    expect(reviewedCandidateValue("guardianEmail", "Name@example.org")).toBe("Name@example.org");
    expect(reviewedCandidateValue("guardianPhone", "٠٥٥١٢٣٤٥٦٧")).toBe("0551234567");
    expect(reviewedCandidateValue("guardianPhone", "abc")).toBe("");
    expect(reviewedCandidateValue("guardianPhone", "-------")).toBe("");
    expect(reviewedCandidateValue("firstName", " محمد ")).toBe("محمد");
  });
});

test("deskew estimates positive and negative synthetic baselines but leaves blank and horizontal crops alone", () => {
  const w = 400, h = 120;
  const make = (angle: number) => {
    const m = new Uint8Array(w * h);
    for (const baseline of [25, 60, 90]) {
      for (let x = 10; x < w - 10; x++) {
        if (x % 23 > 17) continue;
        const y = Math.round(baseline + Math.tan(angle * Math.PI / 180) * (x - w / 2));
        for (let k = -1; k <= 1; k++) if (y + k >= 0 && y + k < h) m[(y + k) * w + x] = 1;
      }
    }
    return m;
  };
  for (const a of [-4, 3, 5]) expect(Math.abs(estimatePaperSkew(make(a), w, h) - a)).toBeLessThanOrEqual(1);
  expect(estimatePaperSkew(make(0), w, h)).toBe(0);
  expect(estimatePaperSkew(new Uint8Array(w * h), w, h)).toBe(0);
  expect(estimatePaperSkew(new Uint8Array(1), w, h)).toBe(0);
});

import { agreement, arabicText, decodeArabic, extractInk } from "@/lib/paper-ink";
import { pageProjection } from "@/lib/registration-align";
import { photoDimensions } from "@/lib/registration-photo";
import { readRegistrationFields } from "@/lib/registration-reader";

describe("Arabic registration reader", () => {
  test("decodes CTC in Arabic reading order without reversing the display twice", () => {
    const chars = ["", "م", "ح", "د", "<unk>"];
    const scores = (ids: number[]) =>
      Float32Array.from(ids.flatMap((id) => chars.map((_, i) => i === id ? .97 : .0075)));
    const value = decodeArabic(scores([3, 3, 0, 1, 1, 0, 2, 0, 1]), chars);
    expect(value).toEqual({ text: "محمد", confidence: 97 });
    expect(decodeArabic(scores([3, 4, 1]), chars).text).toBe("");
    expect(decodeArabic(new Float32Array(4), chars).text).toBe("");
    expect(arabicText("شیماء")).toBe("شيماء");
    expect(arabicText("عبد الرحمن")).toBe("عبد الرحمن");
    for (const text of ["¯ # 99", "مohamed", "yajao ا", "\u202eمحمد", "ـــ", "د", "مللللل", "م ح 1"]) {
      expect(arabicText(text)).toBe("");
    }
  });
  test("withholds low-scoring or disagreeing suggestions", () => {
    const good = { text: "ليلى", confidence: 98 }, low = { ...good, confidence: 46 };
    expect(agreement([good, { text: "سلمى", confidence: 99 }]).text).toBe("");
    expect(agreement([good, low, low]).text).toBe("");
    expect(agreement([good, good]).text).toBe("ليلى");
  });
  test("removes shadows, rules and dust while retaining detached dots", () => {
    const w = 280, h = 70;
    const pixels = new Uint8ClampedArray(w * h * 4);
    function draw(x: number, y: number, dx: number, dy: number, n: number) {
      for (let j = y; j < y + dy; j++) {
        for (let i = x; i < x + dx; i++) pixels.fill(n, 4 * (j * w + i), 4 * (j * w + i) + 3);
      }
    }
    for (let x = 0; x < w; x++) draw(x, 0, 1, h, 170 + Math.floor(x / 4));
    draw(0, h - 4, w, 2, 102);
    draw(8, 3, 1, 1, 0);
    expect(extractInk(pixels, w, h)).toBeNull();
    draw(150, 39, 70, 4, 25);
    draw(199, 22, 4, 4, 25);
    draw(210, 22, 4, 4, 25);
    const line = extractInk(pixels, w, h)!;
    expect([line.width, line.height]).toEqual([70, 21]);
    expect(line.binary[50]).toBe(0);
    expect(line.binary[60]).toBe(0);
  });
  test("perspective maps every A4 corner back to its point and rejects crossing selections", () => {
    const points = [{ x: .12, y: .07 }, { x: .82, y: .14 }, { x: .95, y: .94 }, { x: .01, y: .90 }];
    const m = pageProjection(points);
    for (const [i, [u, v]] of [[0, 0], [1, 0], [1, 1], [0, 1]].entries()) {
      const z = 1 + m.g * u + m.h * v;
      expect((m.x + u * m.xx + v * m.xy) / z).toBeCloseTo(points[i].x);
      expect((m.y + u * m.yx + v * m.yy) / z).toBeCloseTo(points[i].y);
    }
    expect(() => pageProjection([points[0], points[2], points[1], points[3]])).toThrow();
    expect(() => pageProjection([points[0], points[0], points[0], points[0]])).toThrow();
  });
  test("rejects oversized, ambiguous and mislabeled image headers before decode", () => {
    const png = new Uint8Array([
      137,
      80,
      78,
      71,
      13,
      10,
      26,
      10,
      0,
      0,
      0,
      13,
      73,
      72,
      68,
      82,
      0,
      0,
      4,
      0,
      0,
      0,
      3,
      0,
    ]);
    expect(photoDimensions(png, "image/png")).toEqual({ width: 1024, height: 768 });
    expect(() => photoDimensions(png, "image/jpeg")).toThrow();
    expect(() => photoDimensions(png.slice(0, 20), "image/png")).toThrow();
    png[18] = 32;
    png[22] = 32;
    expect(() => photoDimensions(png, "image/png")).toThrow();
    const jpeg = new Uint8Array([255, 216, 255, 192, 0, 8, 8, 3, 0, 4, 0, 3, 255, 217]);
    expect(photoDimensions(jpeg, "image/jpeg")).toEqual({ width: 1024, height: 768 });
    expect(() => photoDimensions(jpeg.slice(0, 6), "image/jpeg")).toThrow();
  });
  test("guards native apps, cancelled work and excessive numbers of fields", async () => {
    const single = { field: "firstName" as const, region: { x: .1, y: .1, width: .4, height: .2 } };
    platform.mockReturnValue("android");
    native.mockReturnValue(true);
    await expect(readRegistrationFields(new Blob(), [single], "handwriting")).rejects.toThrow(
      "invalid_registration_read",
    );
    platform.mockReturnValue("web");
    native.mockReturnValue(false);
    await expect(readRegistrationFields(new Blob(), Array(9).fill(single), "handwriting")).rejects.toThrow(
      "invalid_registration_read",
    );
    const controller = new AbortController();
    controller.abort();
    await expect(readRegistrationFields(new Blob(), [single], "handwriting", undefined, controller.signal))
      .rejects.toThrow();
  });
});
