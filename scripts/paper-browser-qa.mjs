// Optional isolated QA. Use the project Playwright dependency and an installed
// Chromium (CHROMIUM_PATH), or the existing QOS_BROWSER_QA_DIR toolchain.
// All requests are restricted to the loopback Vite test server.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer as httpServer } from "node:http";
import { extname, resolve } from "node:path";
import { tmpdir } from "node:os";
import { build } from "vite";
import { PDFDocument } from "pdf-lib";
const require = createRequire(import.meta.url);
const browserRequire = createRequire(
  resolve(process.env.QOS_BROWSER_QA_DIR || "/tmp/qos-browser-qa", "package.json"),
);
const { chromium } = require("@playwright/test");
const chromiumPkg = process.env.QOS_BROWSER_QA_DIR ? browserRequire("@sparticuz/chromium") : null;
const executable = chromiumPkg?.default ?? chromiumPkg;
const { createCanvas } = createRequire(require.resolve("pdfjs-dist"))("@napi-rs/canvas");
const html = resolve("client/paper-qa-fixture.html"), entry = resolve("client/paper-qa-fixture.tsx");
const mockAuth = resolve("client/paper-qa-auth.ts"),
  mockLocale = resolve("client/paper-qa-locale.ts"),
  mockDb = resolve("client/paper-qa-db.ts"),
  out = mkdtempSync(resolve(tmpdir(), "qos-paper-browser-"));
const followup = process.env.QOS_CATCHUP === "1" ? await import("./catchup-browser-qa.mjs") : process.env.QOS_FOLLOWUP === "1" ? await import("./followup-browser-qa.mjs") : null;
const fixtureCode =
  'import React from "react";import {createRoot} from "react-dom/client";import SmartPaperRegistration from "./src/pages/SmartPaperRegistration";import "./src/index.css";import {openPaperBatch} from "./src/lib/paper-local-scan";(window as any).__qaScan=openPaperBatch;createRoot(document.getElementById("root")!).render(<SmartPaperRegistration/>);';
let browser, server;
if ([html, entry, mockAuth, mockLocale, mockDb].some(existsSync)) {
  throw Error("Existing fixture files must not be overwritten");
}
try {
  writeFileSync(
    html,
    '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/paper-qa-fixture.tsx"></script></body></html>',
  );
  writeFileSync(entry, followup?.fixture ?? fixtureCode);
  const auth =
    'export const useAuth=()=>({school:{id:"synthetic-school",name:"مدرسة الاختبار",logo_path:null}});';
  const locale = 'export const useLocale=()=>({locale:"ar",direction:"rtl"});';
  const supabase =
    'export function getSupabaseClient(){const chain={select:()=>chain,eq:()=>chain,in:async()=>({data:[],error:null})};return {from:()=>chain,rpc:async()=>{throw Error("QA must never write to a real database");}}}';
  writeFileSync(mockAuth, followup?.auth ?? auth);
  writeFileSync(mockLocale, locale);
  writeFileSync(mockDb, followup?.db ?? supabase);
  await build({
    resolve: {
      alias: [
        { find: "@/contexts/AuthContext", replacement: mockAuth },
        { find: "@/contexts/LocaleContext", replacement: mockLocale },
        { find: "@/lib/supabase", replacement: mockDb },
        { find: /^\.\/supabase(?:\.ts)?$/, replacement: mockDb },
      ],
    },
    build: { outDir: out, emptyOutDir: true, rollupOptions: { input: html } },
  });
  console.log("QOS_BROWSER_QA: isolated fixture bundle built");
  const mime = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json",
    ".wasm": "application/wasm",
    ".png": "image/png",
    ".svg": "image/svg+xml",
  };
  server = httpServer((req, res) => {
    const path = resolve(out, "." + new URL(req.url, "http://127.0.0.1").pathname);
    if (!path.startsWith(out + "/") || !existsSync(path) || !statSync(path).isFile()) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.setHeader("Content-Type", mime[extname(path)] || "application/octet-stream");
    res.end(readFileSync(path));
  });
  await new Promise((ok, fail) => server.once("error", fail).listen(4179, "127.0.0.1", ok));
  browser = await chromium.launch({
    executablePath: executable ? await executable.executablePath() : process.env.CHROMIUM_PATH,
    args: executable?.args,
    headless: true,
  });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const requests = [];
  page.on("request", (r) => {
    if (r.method() !== "GET" || r.url().includes("onnx")) requests.push([r.method(), r.url()]);
  });
  const errors = [];
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.log("QOS_BROWSER_PAGE_ERROR:", e.message);
  });
  page.on("response", (r) => {
    if (r.status() >= 400 && r.url().startsWith("http://127.0.0.1:4179/")) {
      console.log("QOS_BROWSER_HTTP_ERROR:", r.status(), new URL(r.url()).pathname);
    }
  });
  await context.route("**/*", (route) => {
    const url = route.request().url();
    return url.startsWith("http://127.0.0.1:4179/") || url.startsWith("blob:") || url.startsWith("data:")
      ? route.continue()
      : route.abort();
  });
  if (followup) {
    await followup.prepare?.(page);
    await page.goto("http://127.0.0.1:4179/paper-qa-fixture.html");
    await followup.checkFollowup(page);
    assert.deepEqual(errors,[]);
  } else {
  const navigation = await page.goto("http://127.0.0.1:4179/paper-qa-fixture.html", {
    waitUntil: "domcontentloaded",
    timeout: 30000,
  });
  assert.equal(navigation?.status(), 200);
  console.log("QOS_BROWSER_QA: fixture navigated");
  await page.locator(".smart-sheet").waitFor({ timeout: 60000 });
  for (const width of [320, 360, 393, 430, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const layout = await page.evaluate(() => ({
      viewport: innerWidth,
      body: document.documentElement.scrollWidth,
      header: document.querySelector(".smart-no-print").getBoundingClientRect().width,
    }));
    assert.ok(layout.body <= width + 2, JSON.stringify(layout));
    assert.ok(layout.header <= width);
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  const print = await page.pdf({ format: "A4", preferCSSPageSize: true, printBackground: true });
  const printed = await PDFDocument.load(print);
  assert.equal(printed.getPageCount(), 1, "QOS-PAPER-V1 must print as one page");
  const size = printed.getPage(0).getSize();
  assert.ok(Math.abs(size.width - 595.28) < 3 && Math.abs(size.height - 841.89) < 3);
  console.log(
    "QOS_BROWSER_A4: real Chromium printed one A4 page; viewport checks 320/360/393/430/1280 passed",
  );
  const canvas = createCanvas(595, 842), ctx = canvas.getContext("2d");
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, 595, 842);
  ctx.fillStyle = "black";
  ctx.font = "bold 28px sans-serif";
  ctx.fillText("0551234567", 70, 120);
  const pdf = await PDFDocument.create();
  pdf.addPage([595, 842]);
  const jpg = await pdf.embedJpg(canvas.toBuffer("image/jpeg"));
  pdf.addPage([595, 842]).drawImage(jpg, { x: 0, y: 0, width: 595, height: 842 });
  const pdfBytes = Buffer.from(await pdf.save({ useObjectStreams: false }));
  const diagnostic = await page.evaluate(async (bytes) => {
    try {
      const batch = await window.__qaScan(
        new File([new Uint8Array(bytes)], "synthetic.pdf", { type: "application/pdf" }),
      );
      try {
        const page = await batch.render(1);
        return { total: batch.total, blank: page.blank };
      } finally {
        await batch.close();
      }
    } catch (e) {
      return { error: String(e), stack: e?.stack };
    }
  }, Array.from(pdfBytes));
  console.log("QOS_BROWSER_SCAN_DIAGNOSTIC:", JSON.stringify(diagnostic));
  assert.equal(diagnostic.total, 2);
  assert.equal(diagnostic.blank, true);
  await page.locator('input[type="file"]').setInputFiles({
    name: "synthetic.pdf",
    mimeType: "application/pdf",
    buffer: pdfBytes,
  });
  await page.getByText("الصفحة تبدو فارغة. لا يمكن تسجيلها؛ انتقل إلى صفحة أخرى.", { exact: true }).waitFor({
    timeout: 30000,
  }).catch(async (e) => {
    console.log("QOS_BROWSER_SCAN_UI:", (await page.locator("body").innerText()).slice(0, 2500));
    throw e;
  });
  assert.equal(
    await page.getByText("أؤكد أن الصفحة المحددة تخص تلميذًا واحدًا، وأنني راجعت معلوماته وصورته.", {
      exact: true,
    }).count(),
    0,
  );
  await page.getByRole("button", { name: "متابعة الصفحة التالية" }).click();
  await page.getByRole("combobox", { name: "اختيار الصفحة" }).waitFor();
  const selectArea = async (x1 = .1, y1 = .1, x2 = .5, y2 = .2) => {
    const img = page.getByRole("img", { name: "الصفحة الممسوحة" });
    await img.waitFor();
    await img.evaluate((el) => el.decode());
    const b = await img.boundingBox();
    for (const [x, y] of [[x1, y1], [x2, y2]]) {
      await img.click({ position: { x: b.width * x, y: b.height * y } });
    }
  };
  await page.getByLabel("الحقل المراد استخراجه").selectOption("guardianPhone");
  await selectArea();
  await page.getByRole("button", { name: "قراءة النص المحدد" }).click();
  const result = page.getByLabel("صحح النتيجة ثم اعتمدها في النموذج");
  await result.waitFor({ timeout: 90000 }).catch(async (e) => {
    console.log("QOS_BROWSER_OCR_UI:", (await page.locator("body").innerText()).slice(0, 2500));
    throw e;
  });
  assert.equal((await result.inputValue()).replace(/\s+/g, ""), "0551234567");
  await page.getByRole("button", { name: "اعتماد هذا الحقل للمراجعة" }).click();
  assert.ok(await page.getByText("الحقول المعتمدة للمراجعة").isVisible());
  // Camera image, corner marking and OCR must work in an actual production bundle.
  const select = page.locator('input[type="file"]').first();
  const photo = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 1260;
    c.height = 1782;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = "#091674";
    ctx.font = "48px sans-serif";
    ctx.direction = "rtl";
    ctx.textAlign = "right";
    ctx.fillText("خديجة", 570, 282);
    ctx.fillStyle = "#64748b";
    ctx.fillRect(125, 312, 504, 3);
    return c.toDataURL("image/jpeg", .95).split(",")[1];
  });
  await select.setInputFiles({
    name: "camera.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.from(photo, "base64"),
  });
  await page.getByText("camera.jpg", { exact: true }).waitFor();
  const style = page.getByLabel("نوع الكتابة في حقول الأسماء");
  assert.equal(await style.inputValue(), "handwriting");
  await style.selectOption("print");
  const read = page.getByRole("button", { name: "قراءة النص المحدد" });
  assert.ok(await read.isDisabled());
  await selectArea();
  await read.click();
  await result.waitFor({ timeout: 90000 });
  console.log("Printed Arabic result", await result.inputValue());
  assert.equal(await result.inputValue(), "خديجة");
  assert.ok(await page.getByRole("img", { name: "الأصل المكتوب · الاسم" }).isVisible());
  await page.getByRole("button", { name: "تقويم صورة مائلة بأربع زوايا" }).click();
  const scanned = page.getByRole("img", { name: "الصفحة الممسوحة" });
  const box = await scanned.boundingBox();
  for (const [x, y] of [[.004, .004], [.996, .004], [.996, .996], [.004, .996]]) {
    await scanned.click({ position: { x: box.width * x, y: box.height * y } });
  }
  await page.getByRole("button", { name: "العودة إلى الصورة الأصلية" }).waitFor();
  await style.selectOption("handwriting");
  await selectArea();
  await read.click();
  await result.waitFor({ timeout: 90000 });
  assert.ok(requests.some(([, path]) => path.endsWith("/khatt-v2.onnx")));
  assert.equal(await page.getByText(/تعذّر تشغيل القارئ/).count(), 0);
  assert.ok(!await result.inputValue() || /^[\p{Script=Arabic} ]+$/u.test(await result.inputValue()));
  assert.equal(await page.getByText("الحقول المعتمدة للمراجعة").count(), 0);
  await result.fill("خديجة");
  await page.getByRole("button", { name: "اعتماد هذا الحقل للمراجعة" }).click();
  await page.getByText("الحقول المعتمدة للمراجعة").waitFor();
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2),
      "Review overflows at " + width,
    );
  }
  // Deliberately change a previously approved field. The old approval must be removed.
  await result.fill("فاطمة");
  assert.equal(await page.getByText("الحقول المعتمدة للمراجعة").count(), 0);
  await page.evaluate(() => {
    const box = document.querySelector('[data-paper-field="first_name"] .smart-writing');
    box.style.cssText = "font: 14px/23px sans-serif; color: #152370; padding-right: 9px";
    box.textContent = "فاطمة الزهراء";
  });
  const filled = await page.pdf({ format: "A4", preferCSSPageSize: true, printBackground: true });
  await page.evaluate(() => {
    document.querySelector('[data-paper-field="first_name"] .smart-writing').textContent = "";
  });
  await select.setInputFiles({ name: "filled.pdf", mimeType: "application/pdf", buffer: filled });
  await page.getByText("filled.pdf", { exact: true }).waitFor();
  await style.selectOption("print");
  await page.getByRole("checkbox", { name: /QOS-PAPER-V1/ }).check();
  await page.getByRole("button", { name: "قراءة الاستمارة كاملة" }).click();
  await page.getByText(/راجع الحقول مع صورها/).waitFor({ timeout: 120000 });
  const fields = page.locator("fieldset article");
  assert.equal(await fields.count(), 8);
  const readings = await fields.locator("input").evaluateAll((inputs) => inputs.map((input) => input.value));
  console.log("QOS_TEMPLATE", JSON.stringify(readings));
  if (process.env.QOS_QA_CAPTURE) {
    await fields.first().screenshot({ path: resolve(process.env.QOS_QA_CAPTURE, "field.png") });
  }
  assert.equal(readings[0], "فاطمة الزهراء");
  assert.ok(readings.slice(1).every((text) => text === ""));
  // Optional public, single-word handwriting sample. Never provide a school record.
  if (process.env.QOS_QA_PUBLIC_WORD_PNG) {
    const word = readFileSync(process.env.QOS_QA_PUBLIC_WORD_PNG).toString("base64");
    const png = await page.evaluate(async (data) => {
      const image = new Image();
      image.src = "data:image/png;base64," + data;
      await image.decode();
      const c = document.createElement("canvas");
      c.width = 1200;
      c.height = 1700;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, c.width, c.height);
      const width = 70 * image.width / image.height;
      ctx.drawImage(image, 570 - width, 216, width, 70);
      ctx.fillStyle = "#64748b";
      ctx.fillRect(120, 307, 480, 3);
      return c.toDataURL("image/png").split(",")[1];
    }, word);
    await select.setInputFiles({
      name: "public-word.png",
      mimeType: "image/png",
      buffer: Buffer.from(png, "base64"),
    });
    await page.getByText("public-word.png", { exact: true }).waitFor();
    await selectArea();
    await read.click();
    await result.waitFor({ timeout: 90000 });
    const actual = await result.inputValue();
    assert.equal(actual, process.env.QOS_QA_PUBLIC_WORD_EXPECTED);
    console.log("QOS_HANDWRITING: real public word matched in a scanned PNG");
  }
  assert.equal(requests.filter(([method]) => method !== "GET").length, 0);
  console.log(
    "QOS_ARABIC: local JPEG, printed Arabic, alignment, handwriting engine, reviewed correction and phone layout passed",
  );
  assert.equal(errors.length, 0, errors.join("\n"));
  console.log(
    "QOS_BROWSER_OCR: actual local Chromium worker extracted synthetic phone; blank-page skip, region review and no remote data requests passed",
  );
  }
} finally {
  await browser?.close().catch(() => undefined);
  if (server) await new Promise((ok) => server.close(ok));
  for (const p of [html, entry, mockAuth, mockLocale, mockDb]) rmSync(p, { force: true });
  rmSync(out, { recursive: true, force: true });
}
