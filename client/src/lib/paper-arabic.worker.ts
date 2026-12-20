import * as ort from "onnxruntime-web/wasm";
import wasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import hand from "./paper-handwriting-characters.json";
import printed from "./paper-arabic-characters.json";
import { agreement, decodeArabic, type InkLine, type Reading, type ReadingMode, unreadable } from "./paper-ink";

const base = new URL("/paper-ocr-assets/", self.location.origin);
ort.env.wasm.numThreads = 1;
ort.env.wasm.proxy = false;
ort.env.wasm.wasmPaths = { wasm: new URL(wasmUrl, self.location.origin).href };
ort.env.logLevel = "error";
const sessions = new Map<string, ort.InferenceSession>();

// White padding is part of the line model's input. Limit both the tensor and
// the number of passes even if the selection covered the entire page.
function prepare(line: InkLine, handwritten: boolean, margin: number, aspect = 1) {
  const { width: w, height: h } = line;
  const height = handwritten ? 96 : 48;
  const scale = height / (h * (1 + 2 * margin));
  const width = Math.min(handwritten ? 1472 : 1504, Math.ceil((w + 2 * margin * h) * scale * aspect));
  const stride = handwritten ? Math.max(128, width + 64) : Math.max(320, width);
  const data = new Float32Array((handwritten ? 1 : 3) * height * stride);
  if (handwritten) data.fill(1);
  const source = handwritten ? line.binary : line.gray;
  const scaleX = width / (w + 2 * margin * h);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const sx = (x + .5) / scaleX - margin * h - .5, sy = (y + .5) / scale - margin * h - .5;
      let p = 1;
      if (sx >= 0 && sy >= 0 && sx < w && sy < h) {
        const a = Math.floor(sx), b = Math.floor(sy), dx = sx - a, dy = sy - b;
        const c = Math.min(w - 1, a + 1), d = Math.min(h - 1, b + 1);
        p = ((1 - dy) * ((1 - dx) * source[b * w + a] + dx * source[b * w + c]) +
          dy * ((1 - dx) * source[d * w + a] + dx * source[d * w + c])) / 255;
      }
      if (handwritten) data[y * stride + x] = p;
      else for (let ch = 0; ch < 3; ch++) data[(ch * height + y) * stride + x] = 2 * p - 1;
    }
  }
  return new ort.Tensor("float32", data, [1, handwritten ? 1 : 3, height, stride]);
}

// On short handwritten labels, a second rendering helps recover thin strokes
// lost when the paper rule was removed. Do not change the review image.
function strengthen(line: InkLine) {
  const { gray, width } = line;
  const pixels = gray.slice();
  for (let i = 0; i < gray.length; i++) {
    const neighbor = Math.min(gray[i - width] ?? 255, gray[i + width] ?? 255,
      i % width ? gray[i - 1] : 255, (i+1) % width ? gray[i + 1] : 255);
    pixels[i] = Math.min(gray[i], Math.round(neighbor * .8 + 51));
  }
  return pixels;
}

type Job = { line: InkLine; mode: ReadingMode; numeric?: boolean; relation?: boolean; checkName?: boolean };
self.onmessage = async (event: MessageEvent<Job>) => {
  try {
    const { line, mode, numeric = false, relation = false, checkName = false } = event.data;
    const handwritten = !numeric && !relation && mode === "handwriting";
    const vocab = handwritten ? hand : printed;
    const model = handwritten ? "khatt-v2.onnx" : "arabic-pp-ocrv5.onnx";
    const session = sessions.get(model) ?? await ort.InferenceSession.create(new URL(model, base).href, {
      executionProviders: ["wasm"],
      logSeverityLevel: 3,
    });
    sessions.set(model, session);
    const readings: Reading[] = [];
    // Try local contrast as well as a hard threshold. Thin strokes and
    // disconnected dots can disappear from the binary image.
    const margins = handwritten ? [.18, .29, .18, .29, .11] :
      relation ? [.24, .12, .24, .12] : numeric ? [.12, .24, .18] : [.09, .19, .04];
    for (const margin of margins) {
      const gray = handwritten && (readings.length === 2 || readings.length === 3);
      const variant = relation ? { ...line, gray: !readings.length ? line.binary :
        readings.length === 3 ? line.gray : strengthen(line) } : gray ? { ...line, binary: line.gray } : line;
      // A name crossing a rule must retain its spelling at a second aspect
      // ratio, not merely at different padding around the same damaged glyph.
      const alternate = checkName && handwritten && readings.length % 2 === 1;
      const input = prepare(variant, handwritten, margin, alternate ? .8 : 1);
      const output = (await session.run({ [session.inputNames[0]]: input }))[session.outputNames[0]];
      try {
        if (output.type !== "float32" || output.dims[output.dims.length - 1] !== vocab.length) {
          throw Error("ocr_contract");
        }
        const reading = decodeArabic(output.data as Float32Array, vocab, numeric);
        readings.push(relation ? { ...reading, text: reading.text.replace(/[\u064b-\u065f\u0670]/g, "") } : reading);
      } finally {
        input.dispose();
        output.dispose();
      }
      const result = agreement(readings);
      const strong = (result.confidence ?? 0) >= 91;
      const consistent = readings.every(r => !r.text || r.text === result.text);
      const resolved = readings.length === 5 && readings.slice(2, 4).some(r => r.text === result.text) &&
        readings.slice(0, 2).some(r => r.text === result.text) &&
        readings.filter(r => r.text === result.text).length >= 3;
      const stableName = !checkName || !handwritten || [0,1].every(view =>
        readings.some((r,i) => i % 2 === view && r.text === result.text && (r.confidence ?? 0) >= 85));
      if (result.text && stableName && (!handwritten || (strong && (consistent || resolved)))) {
        self.postMessage(result);
        return;
      }
      if (!handwritten && !relation && readings.length === 2 && !readings.some((r) => r.text)) break;
    }
    self.postMessage(unreadable);
  } catch {
    self.postMessage({ error: true });
  }
};
