export type InkLine = { width: number; height: number; gray: Uint8Array; binary: Uint8Array; onRule?: boolean };
export type ReadingMode = "handwriting" | "print" | "latin";
export type Reading = { text: string; confidence: number | null };
export const unreadable: Reading = { text: "", confidence: null };

// Estimate paper brightness separately around each pixel. A blue pen under
// uneven lighting can be lighter than the shaded paper on the other side.
export function extractInk(pixels: Uint8ClampedArray, width: number, height: number): InkLine | null {
  const n = width * height;
  if (width < 8 || height < 8 || n > 5_006_000 || pixels.length !== 4 * n) return null;
  const stride = width + 1, integral = new Uint32Array(stride * (height + 1)), dark = new Uint8Array(n);
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      const k = y * width + x, i = k * 4;
      const lum = (pixels[i] * 77 + pixels[i + 1] * 150 + pixels[i + 2] * 29) >> 8;
      dark[k] = lum;
      row += lum;
      integral[(y + 1) * stride + x + 1] = row + integral[y * stride + x + 1];
    }
  }
  const radius = Math.min(50, Math.max(8, Math.round(height * .36)));
  const hist = new Uint32Array(256);
  for (let y = 0; y < height; y++) {
    const a = Math.max(0, y - radius), b = Math.min(height, y + radius + 1);
    for (let x = 0; x < width; x++) {
      const l = Math.max(0, x - radius), r = Math.min(width, x + radius + 1), k = y * width + x;
      const mean = (integral[b * stride + r] - integral[a * stride + r] - integral[b * stride + l] +
        integral[a * stride + l]) / ((b - a) * (r - l));
      const contrast = Math.max(0, Math.round(mean - dark[k]));
      dark[k] = contrast;
      hist[contrast]++;
    }
  }
  let peak = 255, strong = 0;
  while (peak > 0 && (strong += hist[peak]) < Math.max(8, n * .0008)) peak--;
  if (peak < 25) return null;
  const threshold = Math.max(16, peak * .37);
  const mask = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (dark[i] >= threshold) mask[i] = 1;
  // Suppress form rules, retaining strokes crossing the rule and detached dots.
  for (let y = 0; y < height; y++) {
    let ink = 0;
    for (let x = 0; x < width; x++) ink += mask[y * width + x];
    if (ink < width * .62) continue;
    const gap = Math.max(2, Math.round(height * .06));
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (!(mask[i - gap * width] && mask[i + gap * width])) mask[i] = 0;
    }
  }
  const queue = new Int32Array(n);
  let left = width, right = -1, top = height, bottom = -1, total = 0;
  // Eight-connected components remove scanner specks without eroding letter shapes.
  for (let i = 0; i < n; i++) {
    if (mask[i] !== 1) continue;
    let size = 1, x0 = width, x1 = 0, y0 = height, y1 = 0;
    queue[0] = i;
    mask[i] = 2;
    for (let j = 0; j < size; j++) {
      const k = queue[j], x = k % width, y = Math.floor(k / width);
      x0 = Math.min(x, x0);
      x1 = Math.max(x, x1);
      y0 = Math.min(y, y0);
      y1 = Math.max(y, y1);
      for (let b = Math.max(0, y - 1); b <= Math.min(height - 1, y + 1); b++) {
        for (let a = Math.max(0, x - 1); a <= Math.min(width - 1, x + 1); a++) {
          const neighbor = b * width + a;
          if (mask[neighbor] === 1) {
            mask[neighbor] = 2;
            queue[size++] = neighbor;
          }
        }
      }
    }
    if (
      size < Math.max(3, Math.min(16, Math.round(n * .000025))) ||
      (x1 - x0 > width * .5 && y1 - y0 < height * .08) ||
      (y1 - y0 > height * .75 && x1 - x0 < width * .02 && (x0 < width * .04 || x1 > width * .96))
    ) continue;
    for (let j = 0; j < size; j++) mask[queue[j]] = 3;
    left = Math.min(left, x0);
    right = Math.max(right, x1);
    top = Math.min(top, y0);
    bottom = Math.max(bottom, y1);
    total += size;
  }
  const w = right - left + 1, h = bottom - top + 1;
  if (total < 18 || w < 6 || h < 5 || total > w * h * .8 || total < w * h * .008) return null;
  const binary = new Uint8Array(w * h), gray = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const src = (top + y) * width + left + x, k = y * w + x;
      binary[k] = mask[src] === 3 ? 0 : 255;
      gray[k] = mask[src] === 2 ? 255 : 255 - Math.min(255, Math.round(dark[src] * 255 / peak));
    }
  }
  return { width: w, height: h, gray, binary };
}

export function arabicText(input: string): string {
  const value = input.normalize("NFKC").replace(/[ی]/g, "ي").replace(/ک/g, "ك")
    .replace(/[\u0640\u200e\u200f\u061c]/g, "").replace(/\s+/g, " ").trim();
  const letters = value.replace(/[\u064b-\u065f\u0670 ]/g, "");
  if (
    letters.length < 2 || value.length > 150 || !/^[ء-غف-يڤڨپچگ]+$/u.test(letters) ||
    /(.)\1{3}/u.test(letters)
  ) return "";
  return value;
}

// CTC models predict visual order. Collapse repeated labels before reversing
// the code points. Do not reverse the string again when rendering RTL inputs.
export function decodeArabic(probs: Float32Array, vocabulary: string[], numeric = false): Reading {
  const count = vocabulary.length;
  if (!count || !probs.length || probs.length % count) return unreadable;
  let last = 0, sum = 0, letters = 0;
  const visual: string[] = [];
  for (let i = 0; i < probs.length; i += count) {
    let best = 0;
    for (let j = 1; j < count; j++) if (probs[i + j] > probs[i + best]) best = j;
    if (best && best !== last) {
      if (!Number.isFinite(probs[i + best]) || probs[i + best] < .30) return unreadable;
      const ch = vocabulary[best];
      visual.push(ch);
      if (ch !== " ") {
        letters++;
        sum += probs[i + best];
      }
    }
    last = best;
  }
  const text = numeric ? visual.join("").trim() : arabicText(visual.reverse().join(""));
  if (numeric && !/^[+0-9٠-٩۰-۹ ()./-]+$/u.test(text)) return unreadable;
  return text && letters ? { text, confidence: Math.round(100 * sum / letters) } : unreadable;
}

export function agreement(readings: Reading[]): Reading {
  const valid = readings.filter((r) => r.text && (r.confidence ?? 0) >= 68);
  const groups = new Map<string, number[]>();
  for (const reading of valid) {
    const scores = groups.get(reading.text) ?? [];
    scores.push(reading.confidence!);
    groups.set(reading.text, scores);
  }
  const [winner, runnerUp] = [...groups].sort((a, b) => b[1].length - a[1].length);
  // A second spelling independently reproduced by two passes is ambiguous,
  // even when the other spelling has a narrow 3-to-2 lead.
  if (!winner || winner[1].length < 2 || (runnerUp?.[1].length ?? 0) >= 2) return unreadable;
  const [text, scores] = winner;
  const confidence = Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
  return confidence >= 78 ? { text, confidence } : unreadable;
}
