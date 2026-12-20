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
    expect(reviewedCandidateValue("birthDate", "2011/04/18")).toBe("2011-04-18");
    expect(reviewedCandidateValue("startDate", "٢٠٢٦/٢/٣٠")).toBe("");
    expect(reviewedCandidateValue("guardianPhone", "0550.00.00.00")).toBe("0550000000");
    expect(reviewedCandidateValue("guardianPhone", "0550..00.00.00")).toBe("");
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
  test("numeric line decoding preserves visual order and rejects unexpected letters", () => {
    const chars = ["", "1", "2", "/", "a"];
    const data = (ids: number[]) => Float32Array.from(ids.flatMap(id => chars.map((_,i) => i === id ? .98 : .005)));
    expect(decodeArabic(data([1,1,0,1,3,2]), chars, true).text).toBe("11/2");
    expect(decodeArabic(data([1,4,3,2]), chars, true).text).toBe("");
  });
  test("withholds low-scoring or disagreeing suggestions", () => {
    const good = { text: "ليلى", confidence: 98 }, low = { ...good, confidence: 46 };
    expect(agreement([good, { text: "سلمى", confidence: 99 }]).text).toBe("");
    expect(agreement([good, low, low]).text).toBe("");
    expect(agreement([good, good]).text).toBe("ليلى");
    const other = { text: "ليلا", confidence: 96 };
    expect(agreement([good, other, other, good, good]).text).toBe("");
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
  test("validates still WebP frames with or without a profile, rejecting animation and malformed sizes", () => {
    const tag = (s:string) => Array.from(s, ch=>ch.charCodeAt(0));
    const word = (n:number) => [n & 255, n >>> 8 & 255, n >>> 16 & 255, n >>> 24];
    const chunk = (id:string, data:number[]) => [...tag(id), ...word(data.length), ...data, ...(data.length%2?[0]:[])];
    const webp = (...chunks:number[][]) => {
      const body = chunks.flat();
      return new Uint8Array([...tag("RIFF"), ...word(4+body.length), ...tag("WEBP"), ...body]);
    };
    const frame = chunk("VP8 ",[0,0,0,157,1,42,0,4,0,3]);
    const ext = chunk("VP8X",[32,0,0,0,255,3,0,255,2,0]);
    const lossless = chunk("VP8L",[47,...word(1023 | (767 << 14))]);
    const profile = chunk("ICCP",[1,2,3]);
    const read = (bytes:Uint8Array) => photoDimensions(bytes,"image/webp");
    for (const file of [webp(frame),webp(lossless),webp(ext,profile,frame)]) {
      expect(read(file)).toEqual({width:1024,height:768});
      expect(()=>read(file.slice(0,-1))).toThrow();
      expect(()=>photoDimensions(file,"image/png")).toThrow();
    }
    const wrong=webp(ext,frame); wrong[24]=1;
    const animation=webp(ext,frame); animation[20]|=2;
    const oversize=webp(chunk("VP8L",[47,...word(5999 | (4999 << 14))]));
    for(const file of [animation,wrong,oversize,webp(ext),webp(frame,frame),webp(ext,chunk("ANMF",[]),frame)]) {
      expect(()=>read(file)).toThrow("invalid_registration_photo");
    }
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

import { findRegistrationLayout } from "@/lib/registration-layout";
import { extractWriting } from "@/lib/registration-ink";
import { enrollmentValues, suggestedValue, registrationDraft } from "@/lib/registration-values";

describe("automatic registration layout and ink isolation", () => {
  // Coordinates in the two actual print layouts. The test supplies no field
  // boxes to the reader and never mounts a blank HTML template.
  function form(compact: boolean, rtl = true, skew = 0, handwriting = false) {
    const w = 1000, h = 1414, pixels = new Uint8ClampedArray(4 * w * h).fill(255);
    const draw = (x: number, y: number, width: number, height: number, rgb: number[]) => {
      for (let i = x; i < x + width; i++) for (let j = y; j < y + height; j++) {
        const row = Math.round(j + (i - w / 2) * skew);
        pixels.set(rgb, 4 * (row * w + (rtl ? i : w - 1 - i)));
      }
    };
    const rule = (x: number, y: number, width: number) => {
      draw(x, y, width, 2, [120, 130, 150]);
      draw(x + width - 58, y - (compact ? 40 : 53), 50, 10, [23, 59, 45]);
    };
    if (compact) {
      for (const y of [271, 319, 598, 645, 694]) {
        rule(48, y, 443);
        rule(512, y, 443);
      }
      rule(512, 366, 443);
      rule(512, 482, 443);
      rule(48, 805, 290);
    } else {
      for (const y of [274, 399]) {
        rule(258, y, 327);
        rule(604, y, 327);
      }
      rule(604, 336, 327);
      rule(258, 461, 673);
      for (const y of [588, 650]) {
        rule(72, y, 419);
        rule(510, y, 421);
      }
      rule(72, 712, 859);
      rule(510, 916, 421);
    }
    if (handwriting) {
      const y = compact ? 259 : 257;
      draw(722, y, 80, 4, [30, 35, 110]);
      draw(774, y - 9, 4, 4, [30, 35, 110]);
      draw(799, y - 6, 3, 13, [30, 35, 110]);
    }
    return { pixels, w, h, layout: findRegistrationLayout(pixels, w, h) };
  }
  test.each([true, false])("finds both directions and excludes labels and underlines, compact=%s", compact => {
    for (const rtl of [true, false]) {
      const { pixels, w, h, layout } = form(compact, rtl);
      expect(layout?.kind).toBe(compact ? "compact" : "smart");
      expect(layout?.rtl).toBe(rtl);
      for (const box of Object.values(layout!.boxes)) expect(extractWriting(pixels, w, h, box)).toBeNull();
      expect(layout!.boxes.guardianEmail!.region.width > .7).toBe(!compact);
      expect(!!layout!.photo).toBe(!compact);
    }
  });
  test.each([-.08, .055])("reads the added ink in the correct name column with slope %s", skew => {
    for (const compact of [true, false]) {
      const { pixels, w, h, layout } = form(compact, true, skew, true);
      const first = extractWriting(pixels, w, h, layout!.boxes.firstName!);
      expect(first?.height).toBeGreaterThan(10);
      expect(first?.width).toBeGreaterThan(75);
      expect(extractWriting(pixels, w, h, layout!.boxes.lastName!)).toBeNull();
    }
  });
  test("keeps blue strokes crossing a grey rule and dots below it without reading the rule as ink", () => {
    const {pixels,w,h,layout}=form(false);
    const box=layout!.boxes.firstName!;
    for(let x=673;x<779;x++) for(let y=256;y<=292;y++){
      if ((y>=272 && y<=276) || (x<680 && y<284) || (x>748 && x<756 && y>287))
        pixels.set([25,27,56,255],4*(y*w+x));
    }
    const ink = extractWriting(pixels,w,h,box)!;
    expect(ink.onRule).toBe(true);
    expect(ink.height).toBeGreaterThan(32);
    expect(ink.width).toBeLessThan(125);
    expect(ink.width).toBeGreaterThan(97);
    expect(ink.binary.some((v,i)=>v===0 && i%ink.width===58)).toBe(true);
  });
  test("accepts a complete written grade and rejects ambiguous or invalid combinations",()=>{
    const year={field:"educationYear" as const,region:{x:.2,y:.1,width:.3,height:.04},confidence:96,hasInk:true,text:"السنة الرابعة ابتدائي"};
    expect(registrationDraft([year])).toEqual({educationLevel:"primary",educationYear:"4"});
    expect(registrationDraft([{...year,text:"ثانية متوسط"}])).toEqual({educationLevel:"middle",educationYear:"2"});
    expect(registrationDraft([{...year,text:"سادسة ابتدائي"}])).toEqual({});
    expect(registrationDraft([{...year,text:"ثانوية النور"}])).toEqual({});
    expect(registrationDraft([{...year,confidence:40}])).toEqual({});
  });
  test("ignores the boundary between a shadow and the masked title", () => {
    const { pixels, w, h, layout } = form(false);
    const box = layout!.boxes.lastName!;
    for (let x = box.rule.left; x <= box.rule.right; x++) {
      const brightness = .58 + .39 * (x - box.rule.left) / (box.rule.right - box.rule.left);
      for (let y = 205; y < 292; y++) {
        const start = (y * w + x) * 4;
        for (let channel = 0; channel < 3; channel++) pixels[start + channel] *= brightness;
      }
    }
    expect(extractWriting(pixels, w, h, box)).toBeNull();
  });
  test("does not assign arbitrary writing or malformed scans to names", () => {
    const { pixels, w, h } = form(false);
    pixels.fill(255, w * 4 * 495);
    expect(findRegistrationLayout(pixels, w, h)).toBeNull();
    expect(findRegistrationLayout(pixels, w, w - 1)).toBeNull();
    expect(findRegistrationLayout(new Uint8ClampedArray(2), w, h)).toBeNull();
  });
  test("rejects printed labels, bad formats and uncertain readings before prefill", () => {
    const sample = { field: "firstName" as const, region: {x:0,y:0,width:.2,height:.04}, text:"نوح", confidence:97, hasInk:true };
    expect(suggestedValue(sample)).toBe("نوح");
    for (const patch of [{ hasInk:false }, { text:"اللقب" }, { text:"الاسم" }, { confidence:50 }, { unavailable:true }]) {
      expect(suggestedValue({ ...sample, ...patch })).toBe("");
    }
    expect(suggestedValue({ ...sample, field:"guardianPhone", text:"05512" })).toBe("");
    expect(suggestedValue({ ...sample, field:"guardianRelation", text:"الأب" })).toBe("father");
    expect(suggestedValue({ ...sample, field:"guardianRelation", text:"غير معروف" })).toBe("");
    expect(suggestedValue({ ...sample, field:"educationYear", text:"٣" })).toBe("3");
    expect(enrollmentValues({educationYear:"٣", guardianRelation:"العم"}))
      .toEqual({educationYear:"3", guardianRelation:"uncle"});
    expect(enrollmentValues({birthDate:"٠٢/٠٣/٢٠١٢", lastName:"علي", guardianPhone:"٠٥٥١٢٣٤٥٦٧",
      educationLevel:"ابتدائي", educationYear:"9", guardianRelation:"mother", guardianEmail:"bad@"}))
      .toEqual({birthDate:"2012-03-02", lastName:"علي", guardianPhone:"0551234567",
        educationLevel:"primary", educationYear:"", guardianRelation:"mother", guardianEmail:""});
  });
});
