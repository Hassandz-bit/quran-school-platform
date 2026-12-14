import { MAX_PAGE_PIXELS } from "./paper-local-scan";
export type Corner = { x: number; y: number };

// Project a portrait A4 rectangle onto the four photographed page corners.
// Points are normalized and ordered top-left, top-right, bottom-right, bottom-left.
export function pageProjection(points: Corner[]) {
  if (
    points.length !== 4 ||
    points.some((p) => ![p.x, p.y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1))
  ) throw Error("invalid_corners");
  const [a, b, c, d] = points;
  for (let i = 0; i < 4; i++) {
    const p = points[i], q = points[(i + 1) % 4], r = points[(i + 2) % 4];
    if ((q.x - p.x) * (r.y - q.y) - (q.y - p.y) * (r.x - q.x) < .08) throw Error("invalid_corners");
  }
  if (a.x >= b.x || a.y >= d.y || d.x >= c.x || b.y >= c.y) throw Error("invalid_corners");
  const dx1 = b.x - c.x, dx2 = d.x - c.x, dy1 = b.y - c.y, dy2 = d.y - c.y;
  const dx3 = a.x - b.x + c.x - d.x, dy3 = a.y - b.y + c.y - d.y;
  const det = dx1 * dy2 - dx2 * dy1;
  const g = (dx3 * dy2 - dx2 * dy3) / det, h = (dx1 * dy3 - dx3 * dy1) / det;
  return {
    xx: b.x - a.x + g * b.x,
    xy: d.x - a.x + h * d.x,
    x: a.x,
    yx: b.y - a.y + g * b.y,
    yy: d.y - a.y + h * d.y,
    y: a.y,
    g,
    h,
  };
}

export async function alignPaper(image: Blob, points: Corner[]): Promise<Blob> {
  const m = pageProjection(points);
  const bitmap = await createImageBitmap(image);
  const c = document.createElement("canvas");
  try {
    const w = c.width = bitmap.width, h = c.height = bitmap.height;
    if (w * h > MAX_PAGE_PIXELS + 6000) throw Error("invalid_page");
    const ctx = c.getContext("2d", { alpha: false })!;
    ctx.drawImage(bitmap, 0, 0);
    const input = ctx.getImageData(0, 0, w, h).data;
    const H = c.height = Math.min(2500, Math.max(1400, h)), W = c.width = Math.round(H * 210 / 297);
    const out = ctx.createImageData(W, H);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const u = x / (W - 1), v = y / (H - 1), z = 1 + m.g * u + m.h * v;
        const sx = Math.max(0, Math.min(w - 1, (m.x + m.xx * u + m.xy * v) * (w - 1) / z));
        const sy = Math.max(0, Math.min(h - 1, (m.y + m.yx * u + m.yy * v) * (h - 1) / z));
        const ix = Math.min(w - 2, Math.floor(sx)),
          iy = Math.min(h - 2, Math.floor(sy)),
          fx = sx - ix,
          fy = sy - iy;
        const dst = 4 * (y * W + x), src = 4 * (iy * w + ix);
        for (let j = 0; j < 3; j++) {
          const i = src + j;
          out.data[dst + j] = (1 - fy) * ((1 - fx) * input[i] + fx * input[i + 4]) +
            fy * ((1 - fx) * input[i + 4 * w] + fx * input[i + 4 * w + 4]);
        }
        out.data[dst + 3] = 255;
      }
    }
    ctx.putImageData(out, 0, 0);
    return await new Promise<Blob>((resolve, reject) =>
      c.toBlob((b) => b ? resolve(b) : reject(Error("alignment_failed")), "image/jpeg", .97)
    );
  } finally {
    bitmap.close();
    c.width = 0;
    c.height = 0;
  }
}
