import { extractInk, type InkLine } from "./paper-ink.ts";
import type { WritingBox } from "./registration-layout";

// A pen may sit directly on the printed line. For blue writing on a neutral
// form, the nearby blue channel distinguishes a real stroke from a grey rule,
// even when a phone has compressed the colour at a lower resolution.
function blueWriting(pixels: Uint8ClampedArray, w: number, h: number, box: WritingBox) {
  const { rule, above } = box;
  const width = rule.right - rule.left + 1;
  const baseline = Math.ceil(above * 1.17);
  const height = baseline + Math.ceil(above * .64);
  const band = Math.ceil(above * .08);
  if (width * height > 650_000) return null;
  const gray = new Uint8Array(width * height).fill(255);
  const blue = new Uint8Array(width * height);
  let tinted = 0, dark = 0, crossing = 0;
  for (let x = 0; x < width; x++) {
    const sx = rule.left + x, top = Math.round(rule.y + rule.slope * sx) - baseline;
    for (let y = 0; y < height; y++) {
      if (top + y < 0 || top + y >= h) continue;
      const i = 4 * ((top + y) * w + sx), j = y * width + x;
      const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
      gray[j] = g;
      blue[j] = Math.max(0, Math.min(b - g, b - r, b - g + r - g));
      if (g >= 165 || y < baseline - above * .86) continue;
      if (y < baseline - band) {
        dark++;
        if (blue[j] >= 10) tinted++;
      } else if (blue[j] >= 9) crossing++;
    }
  }
  if (crossing < 4 || tinted < Math.max(14, .18 * dark)) return null;
  const strip = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let y = 0; y < height; y++) {
    const nearRule = Math.abs(y - baseline) <= band;
    // Estimate each row separately. Only suppress the lightness of the rule,
    // retaining strokes darker than the paper underneath them.
    const level = nearRule ? gray.slice(y * width, (y + 1) * width).sort()[Math.floor(width * .45)] : 255;
    for (let x = 0; x < width; x++) {
      const j = y * width + x;
      let strength = 0;
      if (y >= baseline - above * .94 && y < baseline - band && x > above * .6 && x < width - above * .15) {
        strength = 12;
      } else {
        for (let row = Math.max(0,y-2); row <= Math.min(height-1,y+2); row++)
          for (let col = Math.max(0,x-3); col <= Math.min(width-1,x+3); col++)
            strength = Math.max(strength, blue[row * width + col]);
      }
      let contrast = Math.max(0, level - gray[j]);
      if (nearRule && strength > 6) contrast = Math.max(contrast, 255 - gray[j] - (255 - level) * .42);
      if (y > baseline + above * .25 || y < baseline - above * .94 || x < above * .58) strength -= 5;
      contrast *= Math.min(1, Math.max(0, (strength - 3) / 4));
      if (nearRule && strength >= 7 && gray[j] < level - 28) contrast = 255 - gray[j];
      strip.fill(255 - Math.floor(contrast), j * 4, j * 4 + 3);
    }
  }
  const line = extractInk(strip, width, height);
  return line ? { ...line, onRule: true } : null;
}

// Sample the strip relative to its own detected baseline, not the position
// of an empty form on screen. Keep the page unchanged for review and archiving.
export function extractWriting(pixels: Uint8ClampedArray, w: number, h: number, box: WritingBox): InkLine | null {
  const { rule, above, below } = box;
  const width = rule.right - rule.left + 1;
  const extra = Math.round(above * .55);
  const height = extra + above + below, baseline = extra + above;
  if (width < 8 || height < 8 || width * height > 650_000 || pixels.length !== w * h * 4) return null;
  const tinted = blueWriting(pixels, w, h, box);
  if (tinted) return tinted;
  const strip = new Uint8ClampedArray(width * height * 4).fill(255);
  const band = Math.max(2, Math.round(above * .065));
  const body = new Uint8Array(width);
  const background = new Uint8Array(width);
  for (let x = 0; x < width; x++) {
    const sx = x + rule.left;
    const top = Math.round(rule.y + rule.slope * sx) - baseline;
    for (let y = 0; y < height; y++) {
      const sy = top + y;
      if (sy < 0 || sy >= h) continue;
      const i = (sy * w + sx) * 4;
      const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
      // The slate rules and printed green labels are not pen marks. Allow
      // saturated blue pen ascenders above the box, and dots below the rule.
      const blue = b - r > 45 && b - g > 26 && r < 185;
      const neutral = Math.max(r, g, b) - Math.min(r, g, b) < 16;
      if (y < extra && !blue && !(neutral && r < 165 && y >= extra - above * .24)) continue;
      if (y > extra + above * .08 && y < baseline - band && (blue || Math.max(r, g, b) < 145)) body[x]++;
      const dst = 4 * (y * width + x);
      const value = blue ? Math.min(r, g) : (r * 77 + g * 150 + b * 29) >> 8;
      if (y >= extra && y < baseline - band) background[x] = Math.max(background[x], value);
      strip.fill(value, dst, dst + 3);
    }
  }

  // Black-pen dots often rise above the normal box. Retain this narrow
  // extension only above real strokes. A printed label on a grayscale scan
  // continues into the title row; suppress its columns independently.
  const halo = Math.max(2, Math.round(above * .2));
  for (let x = 0; x < width; x++) {
    let support = 0, printed = 0, paper = 0;
    for (let j = Math.max(0, x - halo); j <= Math.min(width - 1, x + halo); j++) {
      support += body[j];
      paper = Math.max(paper, background[j]);
      const sx = rule.left + j, y0 = Math.round(rule.y + rule.slope * sx) - above;
      for (let y = y0 - Math.round(above * .42); y < y0 - above * .23; y += 2) {
        if (pixels[4 * (y * w + sx) + 1] < 145) printed++;
      }
    }
    const label = printed > halo * .7;
    for (let y = 0; y < extra; y++) {
      const i = (y * width + x) * 4;
      // Pure white padding creates an artificial horizontal stroke in a
      // shaded photo. Match the paper around this column instead.
      if (strip[i] === 255) { strip.fill(paper, i, i + 3); continue; }
      const sy = Math.round(rule.y + rule.slope * (rule.left + x)) - baseline + y;
      const src = (sy * w + rule.left + x) * 4;
      const blackDot = y >= extra - above * .13 && Math.abs(pixels[src] - pixels[src + 1]) <= 6 &&
        Math.abs(pixels[src] - pixels[src + 2]) <= 6;
      if (support < 4 || (label && !blackDot && pixels[src + 2] - pixels[src] <= 45)) strip.fill(paper, i, i + 3);
    }
  }

  // Replace only the narrow rule band with local paper brightness. Preserve
  // crossings (including the tails of Arabic characters) by interpolation.
  const pos = (x: number, y: number) => (y * width + x) * 4;
  for (let x = 0; x < width; x++) {
    const top = strip[pos(x, baseline - band - 1)];
    const bottom = strip[pos(x, Math.min(height - 1, baseline + band + 1))];
    for (let y = baseline - band; y <= Math.min(height - 1, baseline + band); y++) {
      const i = pos(x,y);
      strip.fill(Math.max(top, bottom), i, i + 3);
    }
  }
  return extractInk(strip, width, height);
}

// A blank frame contains printed instructions in the middle. Do not propose
// that text as a student portrait. This is a coverage check, not face detection.
export function hasPhoto(pixels: Uint8ClampedArray, w: number, h: number,
  region: { x: number; y: number; width: number; height: number }) {
  let filled = 0;
  for (let j = 1; j <= 10; j++) for (let i = 1; i <= 10; i++) {
    const x = Math.min(w - 1, Math.floor((region.x + region.width * i / 11) * w));
    const y = Math.min(h - 1, Math.floor((region.y + region.height * j / 11) * h));
    const at = (y * w + x) * 4;
    if (pixels[at] + pixels[at + 1] + pixels[at + 2] < 570) filled++;
  }
  return filled >= 20;
}
