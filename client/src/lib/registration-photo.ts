import { MAX_PAGE_PIXELS, MAX_PAPER_EDGE, type OpenPaperBatch } from "./paper-local-scan";
import { SMART_PAPER_MAX_BYTES } from "./smart-paper-registration";
import { isPaperWebAvailable } from "./paper-web-only";

// Read still WebP dimensions before allocating a bitmap. Extended containers
// may carry a colour profile before the actual VP8 or VP8L image. Check both
// sizes so that a small declared canvas cannot hide a larger encoded frame.
function webpSize(data: Uint8Array) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const tag = (i: number) => String.fromCharCode(data[i], data[i+1], data[i+2], data[i+3]);
  const u32 = (i: number) => view.getUint32(i, true);
  const invalid = (): never => { throw Error("invalid_registration_photo"); };
  if (data.length < 20 || tag(0) !== "RIFF" || tag(8) !== "WEBP" || u32(4) !== data.length - 8) invalid();
  let width = 0, height = 0, canvasWidth = 0, canvasHeight = 0;
  for (let i = 12; i < data.length;) {
    if (i + 8 > data.length) invalid();
    const name = tag(i), length = u32(i + 4), start = i + 8;
    i = start + length + length % 2;
    if (i > data.length || name === "ANIM" || name === "ANMF") invalid();
    if (name === "VP8X") {
      if (start !== 20 || length !== 10 || (data[start] & 2)) invalid();
      canvasWidth = 1 + (u32(start + 4) & 0xffffff);
      canvasHeight = 1 + (u32(start + 6) >>> 8);
    } else if (name === "VP8 ") {
      if (width || length < 10 || (data[start] & 1) ||
          data[start + 3] !== 0x9d || data[start + 4] !== 1 || data[start + 5] !== 0x2a) invalid();
      width = view.getUint16(start + 6, true) & 0x3fff;
      height = view.getUint16(start + 8, true) & 0x3fff;
      if (!width || !height) invalid();
    } else if (name === "VP8L") {
      if (width || length < 5 || data[start] !== 0x2f || data[start + 4] & 0xe0) invalid();
      const sizes = u32(start + 1);
      width = 1 + (sizes & 0x3fff);
      height = 1 + ((sizes >>> 14) & 0x3fff);
    }
  }
  if (!width || (canvasWidth && (canvasWidth !== width || canvasHeight !== height))) invalid();
  return { width, height };
}

export function photoDimensions(data: Uint8Array, type: string) {
  const u16 = (i: number) => data[i] * 256 + data[i + 1];
  let width = 0, height = 0;
  if (
    type === "image/png" &&
    [137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82].every((v, i) => data[i] === v)
  ) {
    width = u16(16) * 65536 + u16(18);
    height = u16(20) * 65536 + u16(22);
  } else if (type === "image/webp") {
    ({ width, height } = webpSize(data));
  } else if (type === "image/jpeg" && u16(0) === 0xffd8) {
    for (let i = 2; i < data.length - 9;) {
      if (data[i++] !== 255) break;
      while (data[i] === 255) i++;
      const tag = data[i++], size = u16(i);
      if (size < 2 || i + size > data.length || tag === 0xda) break;
      if ([0xc0, 0xc1, 0xc2].includes(tag) && size >= 8) {
        height = u16(i + 3);
        width = u16(i + 5);
        break;
      }
      i += size;
    }
  }
  if (!(width >= 160 && height >= 160 && width <= 10000 && height <= 10000 && width * height <= 24_000_000)) {
    throw Error("invalid_registration_photo");
  }
  return { width, height };
}

// The archived document is one raster-only PDF. Keep the original photo digest
// for repeat submissions even after a rotation or a different JPEG encoder.
export async function openRegistrationPhoto(file: File): Promise<OpenPaperBatch> {
  if (!isPaperWebAvailable() || !file.size || file.size > SMART_PAPER_MAX_BYTES) {
    throw Error("invalid_registration_photo");
  }
  const data = new Uint8Array(await file.arrayBuffer());
  const size = photoDimensions(data, file.type);
  const digest = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", data)),
    (x) => x.toString(16).padStart(2, "0"),
  ).join("");
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const { width: w, height: h } = bitmap;
  if (w * h !== size.width * size.height) {
    bitmap.close();
    throw Error("invalid_registration_photo");
  }
  const scale = Math.min(1, MAX_PAPER_EDGE / Math.max(w, h), Math.sqrt(MAX_PAGE_PIXELS / (w * h)));
  let closed = false;
  return {
    total: 1,
    digestForPage: async (n) => {
      if (n !== 1) throw Error("invalid_page");
      return digest;
    },
    close: async () => {
      if (!closed) bitmap.close();
      closed = true;
    },
    render: async (page, turns = 0) => {
      if (page !== 1 || closed || !Number.isInteger(turns)) throw Error("invalid_page");
      const c = document.createElement("canvas");
      const width = c.width = Math.floor((turns % 2 ? h : w) * scale),
        height = c.height = Math.floor((turns % 2 ? w : h) * scale);
      try {
        const ctx = c.getContext("2d", { alpha: false })!;
        ctx.fillStyle = "white";
        ctx.fillRect(0, 0, width, height);
        ctx.translate(width / 2, height / 2);
        ctx.rotate(turns * Math.PI / 2);
        ctx.drawImage(bitmap, -w * scale / 2, -h * scale / 2, w * scale, h * scale);
        const pix = ctx.getImageData(0, 0, width, height).data;
        let min = 255, max = 0, dark = 0;
        for (let i = 0; i < pix.length; i += 4 * 17) {
          const v = (pix[i] + pix[i + 1] + pix[i + 2]) / 3;
          min = Math.min(min, v);
          max = Math.max(max, v);
          if (v < 200) dark++;
        }
        const blank = max - min < 35 || dark < Math.max(12, width * height / 17000);
        const archive = await new Promise<Blob>((ok, fail) =>
          c.toBlob((b) => b ? ok(b) : fail(Error("render_failed")), "image/jpeg", .95)
        );
        // Avoid a second lossy encode of a small phone scan before recognition.
        // The archived PDF still contains only the sanitized raster.
        const image = turns === 0 && scale === 1 ? file : archive;
        const { PDFDocument } = await import("pdf-lib");
        const safe = await PDFDocument.create({ updateMetadata: false });
        const jpg = await safe.embedJpg(await archive.arrayBuffer());
        const ratio = 842 / Math.max(width, height);
        const target = safe.addPage([width * ratio, height * ratio]);
        target.drawImage(jpg, { x: 0, y: 0, ...target.getSize() });
        const pdf = new File(
          [new Uint8Array(await safe.save({ useObjectStreams: false }))],
          "registration-page-1.pdf",
          { type: "application/pdf" },
        );
        if (pdf.size > SMART_PAPER_MAX_BYTES) throw Error("raster_pdf_too_large");
        return { page, total: 1, digest, image, pdf, width, height, blank };
      } finally {
        c.width = 0;
        c.height = 0;
      }
    },
  };
}
