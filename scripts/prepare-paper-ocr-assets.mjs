import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { resolve } from "node:path";
const out=resolve("client/public/paper-ocr-assets");
const node=resolve("node_modules");
rmSync(out,{recursive:true,force:true});
mkdirSync(out,{recursive:true});
function copy(source,dest){
 if(!existsSync(source)) throw new Error("Missing pinned paper OCR asset: "+source);
 cpSync(source,dest,{recursive:true});
}
mkdirSync(resolve(out,"core"),{recursive:true});
mkdirSync(resolve(out,"lang"),{recursive:true});
copy(resolve(node,"pdfjs-dist/legacy/build/pdf.worker.min.mjs"),resolve(out,"pdf.worker.min.mjs"));
copy(resolve(node,"tesseract.js/dist/worker.min.js"),resolve(out,"worker.min.js"));
const core=resolve(node,"tesseract.js-core");
const files=readdirSync(core).filter(name=>/^tesseract-core.*\.(?:js|wasm)$/.test(name));
if(!files.some(name=>name.endsWith(".wasm.js"))) throw new Error("Missing Tesseract WASM loader");
for(const file of files)copy(resolve(core,file),resolve(out,"core",file));
for(const lang of ["ara","eng","fra"])copy(resolve(node,"@tesseract.js-data",lang,"4.0.0_best_int",lang+".traineddata.gz"),resolve(out,"lang",lang+".traineddata.gz"));
console.log("QuranOS: self-hosted PDF/OCR assets prepared; no runtime CDN.");
