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
  const review = page.locator('section[aria-label="قراءة الاستمارة"][aria-busy=false]');
  const select = page.locator('input[type="file"]').first();
  const upload = async (name, buffer, mimeType="application/pdf") => {
    await select.setInputFiles({ name, mimeType, buffer });
    await page.getByText(name, { exact: true }).waitFor();
    await review.waitFor({ timeout: 120000 });
  };
  await review.waitFor();
  assert.equal(await page.getByText(/لم أتعرّف على ترتيب السطور/).count(), 1);
  assert.equal(await page.locator("[data-read-field]").count(), 0);
  assert.equal(await page.getByText("الحقل المراد استخراجه").count(), 0);
  await upload("empty-form.pdf", print);
  assert.equal(await page.getByText(/لم تظهر كتابة مضافة/).count(), 1);
  assert.equal(await page.locator("[data-read-field]").count(), 0);

  // Real PDF ink, without flattening it beforehand. This is a synthetic stroke,
  // not a name. It must be visible to the reader but never register a student.
  const inkPdf = await PDFDocument.load(print);
  const annotation = inkPdf.context.obj({
    Type: "Annot", Subtype: "Ink", Rect: [403, 680, 470, 699], C: [.05, .1, .6],
    InkList: [[406, 695, 424, 686, 446, 695, 463, 687]], Border: [0, 0, 2], F: 4,
  });
  inkPdf.getPage(0).node.addAnnot(inkPdf.context.register(annotation));
  await upload("ink.pdf", Buffer.from(await inkPdf.save({useObjectStreams:false})));
  assert.equal(await review.locator("[data-read-field=firstName]").count(), 1);
  assert.ok(requests.some(([, path]) => path.endsWith("/khatt-v2.onnx")));
  assert.equal(await review.getByText(/تعذّر تشغيل القارئ/).count(), 0);
  console.log("QOS_INK: visible PDF pen annotation reached the local handwriting worker");

  await page.evaluate(() => {
    for (const [key, text] of [["first_name","فاطمة الزهراء"],["guardian_phone","0551234567"]]) {
      const box = document.querySelector('[data-paper-field="' + key + '"] .smart-writing');
      box.style.cssText = "font: 14px/23px sans-serif; color: #152370; padding-right: 9px";
      box.textContent = text;
    }
  });
  const filled = await page.pdf({ format: "A4", preferCSSPageSize: true, printBackground: true });
  await page.evaluate(() => {
    for (const box of document.querySelectorAll(".smart-writing")) {
      box.textContent = "";
      box.removeAttribute("style");
    }
  });
  await upload("filled.pdf", filled);
  assert.equal(await review.locator("#read-guardianPhone").inputValue(), "0551234567");
  assert.equal(await review.locator("[data-read-field]").count(), 2, "printed titles are not entries");
  await review.getByText("عرض الصفحة وإعدادات القراءة").click();
  await page.getByLabel("نوع الكتابة", {exact:true}).selectOption("print");
  await review.waitFor({timeout:120000});
  assert.equal(await review.locator("#read-firstName").inputValue(), "فاطمة الزهراء");
  assert.equal(await review.getByRole("img",{name:"الأصل المكتوب · الاسم"}).count(),1);
  await review.locator("#read-firstName").fill("خديجة");
  await review.getByRole("button",{name:"إعادة القراءة"}).click();
  await review.waitFor({timeout:120000});
  assert.equal(await review.locator("#read-firstName").inputValue(), "خديجة");
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({width,height:900});
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2),
      "Review overflows at " + width);
  }
  await page.getByRole("checkbox", { name: /أؤكد أن الصفحة/ }).check();
  await page.locator('input[value="خديجة"]').nth(1).waitFor();
  assert.equal(await page.locator('input[value="خديجة"]').count(),2, "corrected draft reached the student wizard");
  await page.getByRole("checkbox", { name: /أؤكد أن الصفحة/ }).uncheck();

  // Exercise the same upload path for a camera image. Optionally include a
  // licensed, public test word, never a student document or a production login.
  const word = process.env.QOS_QA_PUBLIC_WORD_PNG
    ? readFileSync(process.env.QOS_QA_PUBLIC_WORD_PNG).toString("base64") : null;
  const {jpeg, png, webp} = await page.evaluate(async ({bytes, word}) => {
    const batch = await window.__qaScan(new File([new Uint8Array(bytes)],"blank.pdf",{type:"application/pdf"}));
    const blank = await batch.render(1);
    await batch.close();
    const canvas = document.createElement("canvas");
    canvas.width = blank.width; canvas.height = blank.height;
    const ctx = canvas.getContext("2d");
    const paper = await createImageBitmap(blank.image);
    ctx.drawImage(paper, 0, 0); paper.close();
    const png = canvas.toDataURL("image/png").split(",")[1];
    const webp = canvas.toDataURL("image/webp", .96).split(",")[1];
    if (word) {
      const image = new Image();
      image.src = "data:image/png;base64," + word;
      await image.decode();
      const height = blank.height * .020;
      ctx.drawImage(image, blank.width * .73, blank.height * .169, height * image.width / image.height, height);
    } else {
      ctx.fillStyle="#121212";ctx.font="bold 36px sans-serif";
      ctx.fillText("0551234567",blank.width*.60,blank.height*.452);
    }
    return {jpeg:canvas.toDataURL("image/jpeg", .97).split(",")[1], png, webp};
  }, {bytes:Array.from(print),word});
  await upload("camera.jpg", Buffer.from(jpeg,"base64"), "image/jpeg");
  if (word) {
    assert.equal(await review.locator("#read-firstName").inputValue(),process.env.QOS_QA_PUBLIC_WORD_EXPECTED);
    console.log("QOS_HANDWRITING: public handwritten word read automatically from a photographed form");
  } else {
    assert.equal(await review.locator("#read-guardianPhone").inputValue(),"0551234567");
  }
  assert.match(await select.getAttribute("accept"), /image\/webp/);
  await upload("blank.webp", Buffer.from(webp, "base64"), "image/webp");
  assert.equal(await review.getByText(/لم تظهر كتابة مضافة/).count(), 1);
  assert.equal(await review.locator("[data-read-field]").count(), 0);
  await upload("blank.png", Buffer.from(png, "base64"), "image/png");
  assert.equal(await review.locator("[data-read-field]").count(), 0);
  await review.getByText("عرض الصفحة وإعدادات القراءة").click();
  const scanned = review.getByRole("img", {name: "الصفحة الممسوحة"});
  const clickPoints = async points => {
    const box = await scanned.boundingBox();
    for (const [x, y] of points) {
      await scanned.click({position:{x: x * box.width, y: y * box.height}});
    }
  };
  await review.getByText("قص صورة التلميذ").click();
  await clickPoints([[.075,.16],[.22,.29]]);
  const attach = review.getByRole("checkbox", {name:/إرفاق هذه الصورة/});
  await attach.waitFor();
  assert.equal(await attach.isChecked(), false);
  await attach.check();
  await review.getByText("تقويم صورة مائلة").click();
  await clickPoints([[.006,.006],[.994,.006],[.994,.994],[.006,.994]]);
  await review.getByText("العودة إلى الصورة الأصلية").waitFor();
  assert.equal(await attach.count() > 0 && await attach.isChecked(), false, "new geometry cannot attach an old portrait");
  assert.equal(await review.getByText(/لم تظهر كتابة مضافة/).count(), 1);
  assert.equal(requests.filter(([method]) => method !== "GET").length, 0);
  assert.equal(errors.length, 0, errors.join("\n"));
  console.log("QOS_BROWSER_OCR: automatic local extraction, untouched blank form, review and transfer passed");
  }
} finally {
  await browser?.close().catch(() => undefined);
  if (server) await new Promise((ok) => server.close(ok));
  for (const p of [html, entry, mockAuth, mockLocale, mockDb]) rmSync(p, { force: true });
  rmSync(out, { recursive: true, force: true });
}
