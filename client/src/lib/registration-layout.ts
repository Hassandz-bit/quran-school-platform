import type { PaperField, PaperRegion } from "./paper-local-scan";

type Rule = { left: number; right: number; y: number; slope: number };
export type WritingBox = { rule: Rule; above: number; below: number; region: PaperRegion };
export type RegistrationLayout = {
  kind: "smart" | "compact";
  rtl: boolean;
  boxes: Partial<Record<PaperField, WritingBox>>;
  photo?: PaperRegion;
};

const span = (r: Rule) => r.right - r.left;
const at = (r: Rule, x: number) => r.y + r.slope * x;
const mid = (r: Rule) => (r.left + r.right) / 2;

// Measure thin horizontal ridges, not absolute darkness. A photographed line
// can be lighter than the shadow on the opposite side of the sheet.
function rules(data: Uint8ClampedArray, w: number, h: number): Rule[] {
  const step = Math.max(1, Math.round(w / 420)), cols = Math.floor(w / step);
  const reach = Math.max(3, Math.round(w * .0045)), tol = Math.max(1, Math.round(w * .0018));
  const ridges = new Uint8Array(cols * h);
  const covered = new Uint8Array(cols * h);
  const light = (i: number) => (data[i] + data[i + 1] * 2 + data[i + 2]) >> 2;
  const offset = 4 * w * reach;
  for (let x = 0; x < cols; x++) {
    let start = -1;
    for (let y = reach; y < h - reach; y++) {
      const i = 4 * (y * w + x * step);
      const ink = light(i), high = light(i - offset), low = light(i + offset);
      if (ink + 19 < Math.max(high, low) || ink < 85) covered[y * cols + x] = 1;
      if (ink + 19 < Math.min(high, low)) {
        if (start < 0) start = y;
      } else if (start >= 0) {
        if (y - start <= reach * 1.4) ridges[Math.floor((start + y - 1) / 2) * cols + x] = 1;
        start = -1;
      }
    }
  }
  const trace = (x: number, y: number) => {
    const cy = Math.round(y);
    for (let d = 0; d <= tol; d++) {
      if (ridges[(cy - d) * cols + x]) return cy - d;
      if (ridges[(cy + d) * cols + x]) return cy + d;
    }
    return -1;
  };
  // Fit local slopes so a mildly skewed photo need not be deskewed by hand.
  // Bound the search even on textured photographs or malformed input.
  const lines: Rule[] = [];
  const distance = Math.round(cols * .12), window = Math.ceil(distance * step * .22);
  let budget = 30000;
  for (let a = 0; a + distance < cols; a += Math.max(1, Math.round(cols * .04))) {
    const b = a + distance;
    for (let ya = 0; ya < h; ya++) {
      if (!ridges[ya * cols + a]) continue;
      if (lines.some(r => a * step >= r.left && b * step <= r.right &&
        Math.abs(ya - at(r, a * step)) <= tol * 2)) continue;
      for (let yb = ya - window; yb <= ya + window; yb++) {
        if (!ridges[yb * cols + b]) continue;
        if (--budget < 0) return [];
        let hits = 0, sumX = 0, sumY = 0, sumXX = 0, sumXY = 0;
        let slope = (yb - ya) / distance, base = ya - slope * a;
        const sample = (x: number) => {
          const y = trace(x, base + x * slope);
          // Pen strokes can hide the rule locally. Bridge dark crossings
          // without adding their heights to the regression or crossing the
          // white gap between adjacent fields.
          if (y < 0) {
            const at = Math.round(base + x * slope) * cols + x;
            return Boolean(covered[at] || covered[at - cols] || covered[at + cols]);
          }
          hits++;
          sumX += x; sumY += y; sumXX += x * x; sumXY += x * y;
          return true;
        };
        const fit = () => {
          slope = (hits * sumXY - sumX * sumY) / (hits * sumXX - sumX * sumX);
          base = (sumY - slope * sumX) / hits;
        };
        let gap = 0;
        for (let x = a; x <= b; x++) {
          gap = sample(x) ? 0 : gap + 1;
          if (gap >= cols * .012) break;
        }
        if (gap || hits < distance * .82) continue;
        fit();
        const extend = (edge: number, direction: number) => {
          let last = edge;
          for (let x = edge + direction; x >= 0 && x < cols && Math.abs(x - last) <= cols * .012; x += direction) {
            if (sample(x)) {
              last = x;
              if (hits % 8 === 0) fit();
            }
          }
          return last;
        };
        const left = extend(a, -1), right = extend(b, 1);
        if (right - left < cols * .155 || hits < (right - left) * .5) continue;
        fit();
        const rule = { left: left * step, right: right * step, y: base, slope: slope / step };
        if (!lines.some(r => Math.abs(at(rule, mid(rule)) - at(r, mid(rule))) < tol * 2 &&
          Math.abs(mid(r) - mid(rule)) < .08 * w)) lines.push(rule);
        if (lines.length > 100) return [];
        break;
      }
    }
  }
  return lines.sort((a, b) => at(a, w / 2) - at(b, w / 2));
}

function region(left: number, top: number, right: number, bottom: number, w: number, h: number): PaperRegion {
  return { x: left / w, y: top / h, width: (right - left) / w, height: (bottom - top) / h };
}

// Both school forms have a pair of name lines. The smart form has a photo
// beside them, a single birth-date line, and a full-width email. The compact
// form instead has three matching guardian rows. Reject ambiguous geometry.
export function findRegistrationLayout(data: Uint8ClampedArray, w: number, h: number): RegistrationLayout | null {
  if (w < 360 || h < w * .95 || w * h > 5_006_000 || data.length !== w * h * 4) return null;
  const lines = rules(data, w, h);
  const pairs: [Rule, Rule][] = [];
  for (const l of lines) {
    if (span(l) < .17 * w || span(l) > .49 * w) continue;
    const r = lines.find(r => r.left > l.right && r.left - l.right < w * .05 &&
      Math.abs(span(r) - span(l)) < .17 * span(l) &&
      Math.abs(at(l, r.left) - at(r, r.left)) < w * .006 && Math.abs(l.slope - r.slope) < .035);
    if (r) pairs.push([l, r]);
  }

  // If handwriting breaks one of the two name rules into fragments, use
  // the intact half to locate its neighbour. Require actual contrasting
  // pixels along that baseline and the rest of the layout signature below.
  const namesRows = [...pairs];
  for (const line of lines) {
    if (span(line) < .20 * w || span(line) > .46 * w || pairs.some(pair => pair.includes(line))) continue;
    if (at(line, w / 2) > .46 * h) continue;
    for (const direction of [-1, 1]) {
      const shift = direction * Math.round(span(line) * 1.055);
      const other = { ...line, left: line.left + shift, right: line.right + shift };
      if (other.left < 0 || other.right >= w) continue;
      const radius = Math.ceil(w * .0025);
      let matched = 0;
      for (let i = 0; i < 50; i++) {
        const x = Math.round(other.left + (i + .5) * span(other) / 50);
        const y = Math.round(at(other, x));
        const lum = (row: number) => data[4 * (row * w + x) + 1];
        const bg = Math.max(lum(y - 2 * radius), lum(y + 2 * radius));
        for (let k = y - radius; k <= y + radius; k++) {
          if (lum(k) + 27 < bg) { matched++; break; }
        }
      }
      if (matched >= 38) namesRows.push(direction === 1 ? [line, other] : [other, line]);
    }
  }
  const found: RegistrationLayout[] = [];
  for (const names of namesRows) {
    const firstY = at(names[0], w / 2);
    if (firstY < .06 * h || firstY > .46 * h) continue;
    const namesWidth = names[1].right - names[0].left;
    const delta = (line: Rule) => at(line, w / 2) - firstY;
    const aligned = (line: Rule, ref: Rule) => Math.abs(mid(line) - mid(ref)) < .18 * span(ref) &&
      Math.abs(span(line) - span(ref)) < .18 * span(ref) && Math.abs(line.slope - ref.slope) < .065;
    const row = (ref: Rule, index: number, step: number) => lines.find(line =>
      aligned(line, ref) && Math.abs(delta(line) - index * step) < step * .27);
    for (const guardian of pairs) {
      const fullWidth = guardian[1].right - guardian[0].left;
      if (fullWidth < .48 * w || delta(guardian[0]) <= 0) continue;
      const ratio = namesWidth / fullWidth;
      const smart = ratio > .65 && ratio < .89;
      if (!smart && (ratio < .9 || ratio > 1.10)) continue;
      const pitch = delta(guardian[0]) / (smart ? 5 : 7);
      if (pitch < fullWidth * (smart ? .051 : .036) || pitch > fullWidth * (smart ? .098 : .075)) continue;
      const single = names.map(r => row(r, smart ? 1 : 2, pitch));
      if (!!single[0] === !!single[1]) continue;
      const rtl = !!single[1], lead = rtl ? 1 : 0, other = 1 - lead;
      if (smart && Math.abs(names[lead][rtl ? "right" : "left"] - guardian[lead][rtl ? "right" : "left"]) > fullWidth * .1) continue;
      const birth = smart ? single[lead] : row(names[lead], 1, pitch);
      const school = smart ? lines.find(l => Math.abs(delta(l) - 3 * pitch) < .33 * pitch &&
        Math.abs(span(l) - namesWidth) < namesWidth * .12 && Math.abs(mid(l) - (names[0].left + names[1].right) / 2) < fullWidth * .08) : single[lead];
      if (!birth || !school) continue;
      const gY = delta(guardian[0]);
      const guardianRow = (index: number, col: number) => lines.find(l => aligned(l, guardian[col]) &&
        Math.abs(delta(l) - gY - index * pitch) < pitch * .26);
      const phone = guardianRow(1, lead);
      const job = smart ? guardianRow(1, other) : guardianRow(2, lead);
      const email = smart ? lines.find(l => Math.abs(span(l) - fullWidth) < fullWidth * .1 &&
        Math.abs(delta(l) - gY - 2 * pitch) < pitch * .23) : guardianRow(1, other);
      if (!phone || !job || !email) continue;
      const box = (rule: Rule): WritingBox => {
        const above = Math.round(pitch * (smart ? .50 : .45)), below = Math.round(pitch * (smart && rule === email ? .05 : .10));
        const y1 = at(rule, rule.left), y2 = at(rule, rule.right);
        return { rule, above, below, region: region(rule.left, Math.min(y1, y2) - above * 1.24, rule.right,
          Math.max(y1, y2) + below, w, h) };
      };
      const boxes: RegistrationLayout["boxes"] = {
        firstName: box(names[lead]), lastName: box(names[other]), birthDate: box(birth),
        previousSchool: box(school), guardianName: box(guardian[lead]), guardianPhone: box(phone),
        guardianEmail: box(email), guardianJob: box(job), guardianRelation: box(guardian[other]),
      };
      const level = smart && row(names[lead], 2, pitch);
      const year = smart ? row(names[other], 2, pitch) : row(names[lead], 4.5, pitch);
      if (level) boxes.educationLevel = box(level);
      if (year) boxes.educationYear = box(year);
      const start = smart ? lines.find(l => aligned(l, guardian[lead]) &&
        Math.abs(delta(l) - gY - 5.28 * pitch) < .34 * pitch) : lines.find(l =>
        Math.abs(mid(l) - mid(guardian[other])) < fullWidth * .13 &&
        Math.abs(span(l) / fullWidth - .32) < .04 &&
        Math.abs(delta(l) - gY - 4.36 * pitch) < .32 * pitch);
      if (start) boxes.startDate = box(start);
      if (Object.values(boxes).some(({region: r}) => r.y < 0 || r.y + r.height > 1)) continue;
      const layout: RegistrationLayout = { kind: smart ? "smart" : "compact", boxes, rtl };
      if (smart) {
        const size = namesWidth * 35 / 141;
        const x = rtl ? names[0].left - size * 1.12 : names[1].right + size * .12;
        const y = at(names[other], x + size / 2) - pitch * .82;
        if (x >= 0 && x + size <= w && y > 0 && y + size * 45 / 35 <= h)
          layout.photo = region(x + size * .025, y + size * .025, x + size * .975, y + size * 1.25, w, h);
      }
      found.push(layout);
    }
  }
  return found.length === 1 ? found[0] : null;
}
