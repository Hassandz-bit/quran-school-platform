import { isSmartPaperPdf, paperPdfDigest } from "./smart-paper-registration";
import { isPaperWebAvailable } from "./paper-web-only";

export const MAX_PAPER_PAGES=30;
export const MAX_PAGE_PIXELS=5_000_000;
export const MAX_PAPER_EDGE=2600;
export const MAX_PAPER_POINTS=1800;
export type PaperRegion={x:number;y:number;width:number;height:number};
export type PaperField="firstName"|"lastName"|"birthDate"|"previousSchool"|"guardianName"|"guardianPhone"|"guardianEmail"|"guardianJob"|"guardianRelation"|"educationLevel"|"educationYear"|"startDate";
export type PaperCandidate={unavailable?:boolean;hasInk?:boolean;field:PaperField; text:string; confidence:number|null; region:PaperRegion};
export type ScannedPaperPage={page:number;total:number;digest:string;image:Blob;pdf:File;width:number;height:number;blank?:boolean};
export type OpenPaperBatch={total:number;digestForPage:(page:number)=>Promise<string>;render:(page:number,turns?:number)=>Promise<ScannedPaperPage>;close:()=>Promise<void>};
const assetRoot="/paper-ocr-assets";

export function checkedRegion(region:PaperRegion):PaperRegion{
 const {x,y,width,height}=region;
 if(![x,y,width,height].every(Number.isFinite)||x<0||y<0||width<=0||height<=0||x+width>1.000001||y+height>1.000001)throw new Error("invalid_crop");
 return {x,y,width:Math.min(width,1-x),height:Math.min(height,1-y)};
}
export function boundedPaperScale(width:number,height:number):number{
 if(!Number.isFinite(width)||!Number.isFinite(height)||width<1||height<1||width>MAX_PAPER_POINTS||height>MAX_PAPER_POINTS)throw new Error("invalid_page_size");
 return Math.min(3.5,MAX_PAPER_EDGE/Math.max(width,height),Math.sqrt(MAX_PAGE_PIXELS/(width*height)));
}
export async function paperPageDigest(source:string,page:number,total:number):Promise<string>{
 if(!/^[a-f0-9]{64}$/.test(source)||!Number.isInteger(page)||!Number.isInteger(total)||page<1||page>total||total>MAX_PAPER_PAGES)throw new Error("invalid_page");
 if(total===1)return source; // Preserve idempotency for previously registered single-page PDFs.
 const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode("QOS-PAGE-V1:"+source+":"+page));
 return Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,"0")).join("");
}
function jpeg(canvas:HTMLCanvasElement,quality=.9):Promise<Blob>{
 return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error("render_failed")),"image/jpeg",quality));
}
function canvasFor(width:number,height:number){
 const canvas=document.createElement("canvas");
 canvas.width=width;canvas.height=height;
 const ctx=canvas.getContext("2d",{alpha:false});
 if(!ctx)throw new Error("canvas_unavailable");
 ctx.fillStyle="white";ctx.fillRect(0,0,width,height);
 return {canvas,ctx};
}
export async function cropPaperImage(image:Blob,region:PaperRegion):Promise<Blob>{
 const r=checkedRegion(region);
 const bitmap=await createImageBitmap(image);
 let canvas:HTMLCanvasElement|undefined;
 try{
  if(bitmap.width*bitmap.height>MAX_PAGE_PIXELS+6000)throw new Error("image_too_large");
  const sx=Math.floor(r.x*bitmap.width),sy=Math.floor(r.y*bitmap.height);
  const sw=Math.min(bitmap.width-sx,Math.ceil(r.width*bitmap.width)),sh=Math.min(bitmap.height-sy,Math.ceil(r.height*bitmap.height));
  if(sw<8||sh<8)throw new Error("crop_too_small");
  const out=canvasFor(sw,sh);canvas=out.canvas;
  out.ctx.drawImage(bitmap,sx,sy,sw,sh,0,0,sw,sh);
  return await jpeg(canvas,.94);
 }finally{bitmap.close();if(canvas){canvas.width=0;canvas.height=0;}}
}
// Estimate baseline tilt from sparse dark-pixel projections. Do not guess an
// angle for blank or ambiguous crops. Corrections affect OCR pixels only,
// never the original page archive or the approved student photograph.
export function estimatePaperSkew(mask:Uint8Array,width:number,height:number):number{
 if(!Number.isInteger(width)||!Number.isInteger(height)||width<24||height<12||width*height!==mask.length)return 0;
 const xs:number[]=[],ys:number[]=[];
 const step=Math.max(1,Math.ceil(Math.sqrt(width*height/45000)));
 for(let y=0;y<height;y+=step)for(let x=0;x<width;x+=step)if(mask[y*width+x]){xs.push(x);ys.push(y);}
 if(xs.length<40||xs.length>width*height/(step*step)*.6)return 0;
 const margin=Math.ceil(width*.14)+4,bins=new Float64Array(height+margin*2+8);
 const score=(angle:number)=>{
  bins.fill(0);
  const slope=Math.tan(angle*Math.PI/180);
  for(let i=0;i<xs.length;i++){
   const at=ys[i]-(xs[i]-width/2)*slope+margin;
   const base=Math.floor(at),frac=at-base;
   if(base>=0&&base+1<bins.length){bins[base]+=1-frac;bins[base+1]+=frac;}
  }
  return bins.reduce((sum,n)=>sum+n*n,0);
 };
 const zero=score(0);let best=zero,angle=0;
 for(let a=-7;a<=7;a+=.5){
  const n=score(a);
  if(n>best){best=n;angle=a;}
 }
 // Flat projection curves and tiny changes are too uncertain to correct.
 if(Math.abs(angle)<.75||Math.abs(angle)>=7||best<zero*1.12)return 0;
 return angle;
}
export async function prepareOcrCrop(blob:Blob):Promise<Blob>{
 const bitmap=await createImageBitmap(blob);
 let small:HTMLCanvasElement|undefined,rotated:HTMLCanvasElement|undefined;
 try{
  const factor=Math.min(1,700/Math.max(bitmap.width,bitmap.height));
  const w=Math.max(1,Math.round(bitmap.width*factor)),h=Math.max(1,Math.round(bitmap.height*factor));
  const out=canvasFor(w,h);small=out.canvas;
  out.ctx.drawImage(bitmap,0,0,w,h);
  const data=out.ctx.getImageData(0,0,w,h).data;
  const mask=new Uint8Array(w*h);
  for(let i=0;i<mask.length;i++)mask[i]=data[i*4]+data[i*4+1]+data[i*4+2]<480?1:0;
  const angle=estimatePaperSkew(mask,w,h);
  if(!angle)return blob;
  const rad=-angle*Math.PI/180,cos=Math.abs(Math.cos(rad)),sin=Math.abs(Math.sin(rad));
  const nw=Math.ceil(bitmap.width*cos+bitmap.height*sin),nh=Math.ceil(bitmap.height*cos+bitmap.width*sin);
  if(nw*nh>MAX_PAGE_PIXELS+6000)return blob;
  const corrected=canvasFor(nw,nh);rotated=corrected.canvas;
  corrected.ctx.translate(nw/2,nh/2);corrected.ctx.rotate(rad);
  corrected.ctx.drawImage(bitmap,-bitmap.width/2,-bitmap.height/2);
  return await jpeg(rotated,.95);
 }finally{bitmap.close();if(small){small.width=0;small.height=0;}if(rotated){rotated.width=0;rotated.height=0;}}
}

export async function openPaperBatch(file:File, options:{registrationInk?:boolean}={}):Promise<OpenPaperBatch>{
 if(!isPaperWebAvailable())throw new Error("web_only");
 if(!(await isSmartPaperPdf(file)))throw new Error("invalid_pdf");
 const source=await paperPdfDigest(file);
 const pdfjs=await import("pdfjs-dist/legacy/build/pdf.mjs");
 pdfjs.GlobalWorkerOptions.workerSrc=assetRoot+"/pdf.worker.min.mjs";
 const loading=pdfjs.getDocument({
  data:new Uint8Array(await file.arrayBuffer()),
  disableFontFace:true,useSystemFonts:false,
  stopAtErrors:true,enableXfa:false,maxImageSize:12_000_000,
  canvasMaxAreaInBytes:64_000_000,isOffscreenCanvasSupported:false,useWasm:false,
 });
 // Refuse encryption, including password prompts. Never request a password.
 loading.onPassword=()=>{void loading.destroy();};
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{
  const doc=await Promise.race([loading.promise,new Promise<never>((_,reject)=>{timer=setTimeout(()=>{void loading.destroy();reject(new Error("pdf_timeout"));},20000);})]);
  if(timer)clearTimeout(timer);
  if(doc.numPages<1||doc.numPages>MAX_PAPER_PAGES)throw new Error("page_count_limit");
  const [actions,attachments,openAction]=await Promise.all([doc.getJSActions(),doc.getAttachments(),doc.getOpenAction()]);
  const hasEntries=(value:unknown)=>value instanceof Map?value.size>0:!!value && (typeof value!=="object"||Object.keys(value).length>0);
  if(hasEntries(actions)||hasEntries(attachments)||hasEntries(openAction))throw new Error("active_pdf_rejected");
  const total=doc.numPages;
  let closed=false,busy=false;
  return {
   total,
   digestForPage:page=>paperPageDigest(source,page,total),
   close:async()=>{if(!closed){closed=true;await loading.destroy();}},
   render:async(page,turns=0)=>{
    if(closed||busy||!Number.isInteger(page)||page<1||page>total||!Number.isInteger(turns))throw new Error("invalid_page_request");
    busy=true;
    let canvas:HTMLCanvasElement|undefined,renderTimer:ReturnType<typeof setTimeout>|undefined;
    try{
     const p=await doc.getPage(page);
     const angle=((p.rotate+turns*90)%360+360)%360;
     const view=p.getViewport({scale:1,rotation:angle});
     const viewport=p.getViewport({scale:boundedPaperScale(view.width,view.height),rotation:angle});
     const width=Math.ceil(viewport.width),height=Math.ceil(viewport.height);
     const out=canvasFor(width,height);canvas=out.canvas;
     // A pen added in a PDF editor may be a visible Ink annotation. Flatten
     // its appearance into registration pixels, never copy interactive objects.
     const annotationMode=options.registrationInk ? pdfjs.AnnotationMode.ENABLE : pdfjs.AnnotationMode.DISABLE;
     const task=p.render({canvas,canvasContext:out.ctx,viewport,annotationMode});
     await Promise.race([task.promise,new Promise<never>((_,reject)=>{renderTimer=setTimeout(()=>{task.cancel();reject(new Error("page_render_timeout"));},20000);})]);
     const sample=out.ctx.getImageData(0,0,width,height).data;
     let dark=0,seen=0;
     for(let y=0;y<height;y+=8)for(let x=0;x<width;x+=8){const at=(y*width+x)*4;seen++;if(sample[at]+sample[at+1]+sample[at+2]<675)dark++;}
     const blank=dark<Math.max(12,seen*.001);
     const image=await jpeg(canvas);
     // Rebuild one page as pixels only. Do NOT copy the original PDF object graph,
     // scripts, attachments, form actions, metadata or other students' pages.
     const {PDFDocument}=await import("pdf-lib");
     const safe=await PDFDocument.create({updateMetadata:false});
     const jpg=await safe.embedJpg(await image.arrayBuffer());
     const target=safe.addPage([view.width,view.height]);
     target.drawImage(jpg,{x:0,y:0,width:view.width,height:view.height});
     const bytes=await safe.save({useObjectStreams:false});
     const pdf=new File([new Uint8Array(bytes)],"registration-page-"+page+".pdf",{type:"application/pdf"});
     if(pdf.size>10*1024*1024)throw new Error("raster_pdf_too_large");
     p.cleanup();
     return {page,total,digest:await paperPageDigest(source,page,total),image,pdf,width,height,blank};
    }finally{busy=false;if(renderTimer)clearTimeout(renderTimer);if(canvas){canvas.width=0;canvas.height=0;}}
   },
  };
 }catch(error){if(timer)clearTimeout(timer);await loading.destroy().catch(()=>undefined);throw error;}
}

// The original scan and cropped regions never leave this browser.
// Tesseract models and worker files are served from the application origin.
export async function recognizePaperRegions(image:Blob,requests:Array<{region:PaperRegion;field:PaperField}>,onProgress?:(done:number,total:number)=>void):Promise<PaperCandidate[]>{
 if(!isPaperWebAvailable())throw new Error("web_only");
 if(!requests.length||requests.length>12)throw new Error("ocr_field_limit");
 const {createWorker,PSM}=await import("tesseract.js");
 const latinOnly=requests.every(r=>r.field==="guardianEmail"||r.field==="guardianPhone"||r.field==="birthDate");
 let expired=false,initTimer:ReturnType<typeof setTimeout>|undefined;
 const init=createWorker(latinOnly?["eng"]:["ara","fra","eng"],1,{
  workerPath:assetRoot+"/worker.min.js",corePath:assetRoot+"/core",langPath:assetRoot+"/lang",
  workerBlobURL:false,cacheMethod:"none",gzip:true,logger:()=>undefined,
 }).then(async worker=>{if(expired){await worker.terminate();throw new Error("ocr_init_timeout");}return worker;});
 const worker=await Promise.race([init,new Promise<never>((_,reject)=>{initTimer=setTimeout(()=>{expired=true;reject(new Error("ocr_init_timeout"));},60000);})]).finally(()=>{if(initTimer)clearTimeout(initTimer);});
 const candidates:PaperCandidate[]=[];
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{
  await worker.setParameters({tessedit_pageseg_mode:PSM.SINGLE_LINE});
  for(const request of requests){
   const blob=await prepareOcrCrop(await cropPaperImage(image,request.region));
   const response=await Promise.race([worker.recognize(blob),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new Error("ocr_timeout")),45000);})]);
   if(timer)clearTimeout(timer);
   const text=response.data.text.replace(/[\r\n]+/g," ").trim().slice(0,200);
   const confidence=Number.isFinite(response.data.confidence)?Math.max(0,Math.min(100,response.data.confidence)):null;
   candidates.push({field:request.field,text,confidence,region:checkedRegion(request.region)});
   onProgress?.(candidates.length,requests.length);
  }
  return candidates;
 }finally{if(timer)clearTimeout(timer);await worker.terminate();}
}
export async function recognizePaperRegion(image:Blob,region:PaperRegion,field:PaperField):Promise<PaperCandidate>{
 const results=await recognizePaperRegions(image,[{region,field}]);
 return results[0];
}

export function reviewedCandidateValue(field:PaperField,text:string):string{
 const raw=text.trim();
 const value=raw.replace(/[٠-٩]/g,ch=>String(ch.charCodeAt(0)-0x660)).replace(/[۰-۹]/g,ch=>String(ch.charCodeAt(0)-0x6f0));
 // Do not silently fix email or names. Dates are accepted only in unambiguous
 // ISO or day/month/year form and with a valid calendar date.
 if(field==="guardianEmail")return /^[\x21-\x7e]+@[\x21-\x7e]+\.[\x21-\x7e]+$/.test(raw)&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)?raw:"";
 if(field==="guardianPhone"){
  const phone=value.replace(/(?<=\d)\.(?=\d)/g,"");
  return /^\+?[\d ()-]{5,30}$/.test(phone)&&phone.replace(/\D/g,"").length>=5?phone:"";
 }
 if(field==="educationYear")return /^(?:[1-9]|10)$/.test(value)?value:"";
 if(field==="birthDate"||field==="startDate"){
  const m=value.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);
  const yearFirst=value.match(/^(\d{4})[\/.-](\d{1,2})[\/.-](\d{1,2})$/);
  const iso=m?m[3]+"-"+m[2].padStart(2,"0")+"-"+m[1].padStart(2,"0"):
    yearFirst?yearFirst[1]+"-"+yearFirst[2].padStart(2,"0")+"-"+yearFirst[3].padStart(2,"0"):value;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(iso))return "";
  const date=new Date(iso+"T00:00:00Z");
  if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==iso||(field==="birthDate"&&date>new Date()))return "";
  return iso;
 }
 return raw.slice(0,150);
}
