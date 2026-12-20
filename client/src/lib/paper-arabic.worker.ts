import * as ort from "onnxruntime-web/wasm";
import wasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import hand from "./paper-handwriting-characters.json";
import printed from "./paper-arabic-characters.json";
import { agreement, decodeArabic, type InkLine, type ReadingMode, unreadable } from "./paper-ink";

const base = new URL("/paper-ocr-assets/", self.location.origin);
ort.env.wasm.numThreads = 1;
ort.env.wasm.proxy = false;
ort.env.wasm.wasmPaths = { wasm: new URL(wasmUrl, self.location.origin).href };
ort.env.logLevel = "error";
let session: ort.InferenceSession | undefined;

// White padding is part of the line model's input. Limit both the tensor and
// the number of passes even if the selection covered the entire page.
function prepare(line: InkLine, handwritten: boolean, margin: number) {
  const { width: w, height: h } = line;
  const height = handwritten ? 96 : 48;
  const scale = height / (h * (1 + 2 * margin));
  const width = Math.min(handwritten ? 1472 : 1504, Math.ceil(w * scale + 2 * margin * h * scale));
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

self.onmessage = async (event: MessageEvent<{ line: InkLine; mode: ReadingMode }>) => {
  try {
    const { line, mode } = event.data;
    const handwritten = mode === "handwriting";
    const vocab = handwritten ? hand : printed;
    const model = handwritten ? "khatt-v2.onnx" : "arabic-pp-ocrv5.onnx";
    session ??= await ort.InferenceSession.create(new URL(model, base).href, {
      executionProviders: ["wasm"],
      logSeverityLevel: 3,
    });
    const readings = [];
    // Try local contrast as well as a hard threshold. Thin strokes and
    // disconnected dots can disappear from the binary image.
    for (const margin of handwritten ? [.18, .29, .18, .29, .11] : [.09, .19, .04]) {
      const gray = handwritten && (readings.length === 2 || readings.length === 3);
      const input = prepare(gray ? { ...line, binary: line.gray } : line, handwritten, margin);
      const output = (await session.run({ [session.inputNames[0]]: input }))[session.outputNames[0]];
      try {
        if (output.type !== "float32" || output.dims[output.dims.length - 1] !== vocab.length) {
          throw Error("ocr_contract");
        }
        readings.push(decodeArabic(output.data as Float32Array, vocab));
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
      if (result.text && (!handwritten || (strong && (consistent || resolved)))) {
        self.postMessage(result);
        return;
      }
      if (!handwritten && readings.length === 2 && !readings.some((r) => r.text)) break;
    }
    self.postMessage(unreadable);
  } catch {
    self.postMessage({ error: true });
  }
};
