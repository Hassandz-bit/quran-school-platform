// Optional QA, never bundled into the production app. Run in a disposable
// directory with playwright-core and a compatible Chromium installed.
// All requests are restricted to the loopback Vite test server.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {writeFileSync,rmSync,readFileSync,existsSync,statSync} from "node:fs";
import {createServer as httpServer} from "node:http";
import {resolve,extname} from "node:path";
import {build} from "vite";
import {PDFDocument} from "pdf-lib";
const require=createRequire(import.meta.url);
const browserRequire=createRequire(resolve(process.env.QOS_BROWSER_QA_DIR||"/tmp/qos-browser-qa","package.json"));
const {chromium}=browserRequire("playwright-core");
const chromiumPkg=browserRequire("@sparticuz/chromium");
const executable=chromiumPkg.default??chromiumPkg;
const {createCanvas}=createRequire(require.resolve("pdfjs-dist"))("@napi-rs/canvas");
const html=resolve("client/paper-qa-fixture.html"),entry=resolve("client/paper-qa-fixture.tsx");
const mockAuth=resolve("client/paper-qa-auth.ts"),mockLocale=resolve("client/paper-qa-locale.ts"),mockDb=resolve("client/paper-qa-db.ts"),out=resolve("/tmp/qos-paper-browser-build");
const fixtureCode='import React from "react";import {createRoot} from "react-dom/client";import SmartPaperRegistration from "./src/pages/SmartPaperRegistration";import "./src/index.css";import {openPaperBatch} from "./src/lib/paper-local-scan";(window as any).__qaScan=openPaperBatch;createRoot(document.getElementById("root")!).render(<SmartPaperRegistration/>);';
let browser,server;
try{
 writeFileSync(html,'<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/paper-qa-fixture.tsx"></script></body></html>');
 writeFileSync(entry,fixtureCode);
 const auth='export const useAuth=()=>({school:{id:"synthetic-school",name:"مدرسة الاختبار",logo_path:null}});';
 const locale='export const useLocale=()=>({locale:"ar",direction:"rtl"});';
 const supabase='export function getSupabaseClient(){const chain={select:()=>chain,eq:()=>chain,in:async()=>({data:[],error:null})};return {from:()=>chain,rpc:async()=>{throw Error("QA must never write to a real database");}}}';
 writeFileSync(mockAuth,auth);writeFileSync(mockLocale,locale);writeFileSync(mockDb,supabase);
 await build({
  resolve:{alias:[
   {find:"@/contexts/AuthContext",replacement:mockAuth},
   {find:"@/contexts/LocaleContext",replacement:mockLocale},
   {find:"@/lib/supabase",replacement:mockDb},
   {find:/^\.\/supabase(?:\.ts)?$/,replacement:mockDb},
  ]},
  build:{outDir:out,emptyOutDir:true,rollupOptions:{input:html}},
 });
 console.log("QOS_BROWSER_QA: isolated fixture bundle built");
 const mime={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".mjs":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".json":"application/json",".wasm":"application/wasm",".png":"image/png",".svg":"image/svg+xml"};
 server=httpServer((req,res)=>{
  const path=resolve(out,"."+new URL(req.url,"http://127.0.0.1").pathname);
  if(!path.startsWith(out+"/")||!existsSync(path)||!statSync(path).isFile()){res.writeHead(404);res.end();return;}
  res.setHeader("Content-Type",mime[extname(path)]||"application/octet-stream");res.end(readFileSync(path));
 });
 await new Promise((ok,fail)=>server.once("error",fail).listen(4179,"127.0.0.1",ok));
 browser=await chromium.launch({executablePath:await executable.executablePath(),args:executable.args,headless:true});
 const context=await browser.newContext({viewport:{width:1280,height:900}});
 const page=await context.newPage();
 const errors=[];page.on("pageerror",e=>{errors.push(e.message);console.log("QOS_BROWSER_PAGE_ERROR:",e.message);});
 page.on("response",r=>{if(r.status()>=400&&r.url().startsWith("http://127.0.0.1:4179/"))console.log("QOS_BROWSER_HTTP_ERROR:",r.status(),new URL(r.url()).pathname);});
 await context.route("**/*",route=>{
  const url=route.request().url();
  return url.startsWith("http://127.0.0.1:4179/")||url.startsWith("blob:")||url.startsWith("data:")?route.continue():route.abort();
 });
 const navigation=await page.goto("http://127.0.0.1:4179/paper-qa-fixture.html",{waitUntil:"domcontentloaded",timeout:30000});
 assert.equal(navigation?.status(),200);
 console.log("QOS_BROWSER_QA: fixture navigated");
 await page.locator(".smart-sheet").waitFor({timeout:60000});
 for(const width of [320,360,393,430,1280]){
  await page.setViewportSize({width,height:900});
  const layout=await page.evaluate(()=>({viewport:innerWidth,body:document.documentElement.scrollWidth,header:document.querySelector(".smart-no-print").getBoundingClientRect().width}));
  assert.ok(layout.body<=width+2,JSON.stringify(layout));
  assert.ok(layout.header<=width);
 }
 await page.setViewportSize({width:1280,height:900});
 const print=await page.pdf({format:"A4",preferCSSPageSize:true,printBackground:true});
 const printed=await PDFDocument.load(print);
 assert.equal(printed.getPageCount(),1,"QOS-PAPER-V1 must print as one page");
 const size=printed.getPage(0).getSize();
 assert.ok(Math.abs(size.width-595.28)<3&&Math.abs(size.height-841.89)<3);
 console.log("QOS_BROWSER_A4: real Chromium printed one A4 page; viewport checks 320/360/393/430/1280 passed");
 const canvas=createCanvas(595,842),ctx=canvas.getContext("2d");
 ctx.fillStyle="white";ctx.fillRect(0,0,595,842);
 ctx.fillStyle="black";ctx.font="bold 28px sans-serif";ctx.fillText("0551234567",70,120);
 const pdf=await PDFDocument.create();
 pdf.addPage([595,842]);
 const jpg=await pdf.embedJpg(canvas.toBuffer("image/jpeg"));
 pdf.addPage([595,842]).drawImage(jpg,{x:0,y:0,width:595,height:842});
 const pdfBytes=Buffer.from(await pdf.save({useObjectStreams:false}));
 const diagnostic=await page.evaluate(async bytes=>{try{const batch=await window.__qaScan(new File([new Uint8Array(bytes)],"synthetic.pdf",{type:"application/pdf"}));try{const page=await batch.render(1);return {total:batch.total,blank:page.blank};}finally{await batch.close();}}catch(e){return {error:String(e),stack:e?.stack};}},Array.from(pdfBytes));
 console.log("QOS_BROWSER_SCAN_DIAGNOSTIC:",JSON.stringify(diagnostic));
 assert.equal(diagnostic.total,2);assert.equal(diagnostic.blank,true);
 await page.locator('input[type="file"]').setInputFiles({name:"synthetic.pdf",mimeType:"application/pdf",buffer:pdfBytes});
 await page.getByText("الصفحة تبدو فارغة. لا يمكن تسجيلها؛ انتقل إلى صفحة أخرى.",{exact:true}).waitFor({timeout:30000}).catch(async e=>{console.log("QOS_BROWSER_SCAN_UI:",(await page.locator("body").innerText()).slice(0,2500));throw e;});
 assert.equal(await page.getByText("أؤكد أن الصفحة المحددة تخص تلميذًا واحدًا، وأنني راجعت معلوماته وصورته.",{exact:true}).count(),0);
 await page.getByRole("button",{name:"متابعة الصفحة التالية"}).click();
 await page.getByRole("combobox",{name:"اختيار الصفحة"}).waitFor();
 await page.getByLabel("الحقل المراد استخراجه").selectOption("guardianPhone");
 await page.getByRole("button",{name:"قراءة النص المحدد"}).click();
 const result=page.getByLabel("صحح النتيجة ثم اعتمدها في النموذج");
 await result.waitFor({timeout:90000}).catch(async e=>{console.log("QOS_BROWSER_OCR_UI:",(await page.locator("body").innerText()).slice(0,2500));throw e;});
 assert.equal((await result.inputValue()).replace(/\s+/g,""),"0551234567");
 await page.getByRole("button",{name:"اعتماد هذا الحقل للمراجعة"}).click();
 assert.ok(await page.getByText("الحقول المعتمدة للمراجعة").isVisible());
 assert.equal(errors.length,0,errors.join("\n"));
 console.log("QOS_BROWSER_OCR: actual local Chromium worker extracted synthetic phone; blank-page skip, region review and no remote data requests passed");
}finally{
 await browser?.close().catch(()=>undefined);
 if(server)await new Promise(ok=>server.close(ok));
 for(const p of [html,entry,mockAuth,mockLocale,mockDb])rmSync(p,{force:true});rmSync(out,{recursive:true,force:true});
}
