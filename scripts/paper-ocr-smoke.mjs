import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { PDFDocument } from "pdf-lib";
import { createWorker, PSM } from "tesseract.js";

// Real dependency smoke test, synthetic data only. No external OCR or school PII.
// This complements (but does not replace) physical handwriting and browser QA.
const require=createRequire(import.meta.url);
const pdfRequire=createRequire(require.resolve("pdfjs-dist"));
const {createCanvas}=pdfRequire("@napi-rs/canvas");
const pdfjs=await import("pdfjs-dist/legacy/build/pdf.mjs");
const image=createCanvas(1000,240);
const ctx=image.getContext("2d");
ctx.fillStyle="white";ctx.fillRect(0,0,1000,240);ctx.fillStyle="black";ctx.font="bold 65px sans-serif";
ctx.fillText("QOS TEST 12345",70,140);
const data=await PDFDocument.create();
const jpg=await data.embedJpg(image.toBuffer("image/jpeg"));
for(let n=0;n<2;n++){const p=data.addPage([595,842]);p.drawImage(jpg,{x:40,y:500,width:500,height:120});}
const bytes=await data.save({useObjectStreams:false});
const loading=pdfjs.getDocument({data:new Uint8Array(bytes),stopAtErrors:true,disableFontFace:true,useWasm:false});
try{
 const pdf=await loading.promise;
 assert.equal(pdf.numPages,2);
 const p=await pdf.getPage(2),viewport=p.getViewport({scale:1});
 const canvas=createCanvas(Math.ceil(viewport.width),Math.ceil(viewport.height));
 await p.render({canvas,canvasContext:canvas.getContext("2d"),viewport,annotationMode:0}).promise;
 const raster=canvas.toBuffer("image/jpeg");
 assert.ok(raster.length>1000);
 const isolated=await PDFDocument.create();
 const embedded=await isolated.embedJpg(raster);
 isolated.addPage([viewport.width,viewport.height]).drawImage(embedded,{x:0,y:0,width:viewport.width,height:viewport.height});
 const reloaded=await PDFDocument.load(await isolated.save());
 assert.equal(reloaded.getPageCount(),1);
 console.log("QOS_REAL_PDF_SMOKE: parsed and rasterized 2-page synthetic PDF; isolated archive contains exactly 1 page");
}finally{await loading.destroy();}
const worker=await createWorker(["eng"],1,{
 langPath:resolve("client/public/paper-ocr-assets/lang"),
 cacheMethod:"none",gzip:true,logger:()=>undefined,
});
try{
 await worker.setParameters({tessedit_pageseg_mode:PSM.SINGLE_LINE});
 const result=await worker.recognize(image.toBuffer("image/png"));
 assert.equal(result.data.text.replace(/\s+/g," ").trim(),"QOS TEST 12345");
 console.log("QOS_REAL_OCR_SMOKE: pinned local English model recognized synthetic printed text; not handwriting validation");
}finally{await worker.terminate();}
