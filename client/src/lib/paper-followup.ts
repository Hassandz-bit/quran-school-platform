import type { StudyModes,PrintedBounds } from "./class-study-modes.ts";
import { readLevel } from "./followup-digits.ts";
export type PaperSheet={studyModes?:StudyModes|null;approvedProgram?:Record<string,PrintedBounds>|null;id:string;classId:string;className:string;teacherName:string;date:string;program?:Record<string,{surah:number;start:number;end:number}>;roster:{id:string;name:string}[];page:number;total:number;committed:boolean;result?:{attendance:number;quran:number;conduct:number;scans?:{page:number;digest:string;fingerprint:string}[]}};
export const PAGE_W=1600,PAGE_H=1130,ROW_Y=325,ROW_STEP=87;
export const MARKERS=[[25,25],[1575,25],[25,1105],[1575,1105]] as const;
export const groups=[
 {id:"attendance",x:1190,w:160,ar:"الحضور",en:"Attendance",options:["present","absent","late","excused_absence"],labels:["ح","غ","ت","ع"]},
 {id:"new_hifz",x:1000,w:180,ar:"حفظ الجديد",en:"New memorization",options:["5","4","2","1","fail","skip"],labels:["5","4","2","1","×","–"]},
 {id:"new_memorization",x:810,w:180,ar:"التسميع الجديد",en:"New recitation",options:["5","4","2","1","fail","skip"],labels:["5","4","2","1","×","–"]},
 {id:"near_revision",x:620,w:180,ar:"مراجعة قريبة",en:"Near revision",options:["5","4","2","1","fail","skip"],labels:["5","4","2","1","×","–"]},
 {id:"distant_revision",x:430,w:180,ar:"مراجعة بعيدة",en:"Distant revision",options:["5","4","2","1","fail","skip"],labels:["5","4","2","1","×","–"]},
 {id:"conduct",x:240,w:180,ar:"السلوك",en:"Conduct",options:["5","4","2","1","skip"],labels:["5","4","2","1","–"]},
] as const;
// Keep OMR v1 options and coordinates immutable for previously printed paper.
export const LEVEL_TOP=300, LEVEL_STEP=87, NOTES_END=490;
export const levelGroups=groups.map((g,i)=>({
  ...g, x:[1120,990,860,730,600,NOTES_END][i], w:[174,130,130,130,130,110][i],
  options:g.id==="attendance"?g.options:g.id==="conduct"?["5","4","3","2","1","skip"]:["5","4","3","2","1","fail","skip"]
}));
export const levelSignature=[1,0,1,1,0,1] as const;
export const signaturePoint=(i:number)=>({x:465+i*18,y:67});
export const attendanceX=(i:number)=>1273-i*43;
export type GroupId=typeof groups[number]["id"];
export type Marks=Record<GroupId,string>;
export type Reading={marks:Marks;uncertain:GroupId[]};
export function markX(group:typeof groups[number],i:number){return group.x+group.w-(i+.5)*group.w/group.options.length;}
export function sheetBits(id:string):number[]{
 const hex=id.replace(/-/g,"").toLowerCase();if(!/^[0-9a-f]{32}$/.test(hex))throw Error("invalid_sheet_id");
 return [...hex].flatMap(c=>[3,2,1,0].map(bit=>(parseInt(c,16)>>bit)&1));
}
export function bitPoint(i:number){return {x:100+10*(i%32),y:55+10*Math.floor(i/32)};}
export function blankMarks():Marks{return {attendance:"",new_hifz:"",new_memorization:"",near_revision:"",distant_revision:"",conduct:""};}
export function chooseMark(values:readonly number[],options:readonly string[]):string{
 const selected=values.map((v,i)=>({v,i})).filter(x=>x.v>=.24);
 if(selected.length!==1||values.some((v,i)=>i!==selected[0].i&&v>=.12))return "";
 return options[selected[0].i]??"";
}
type Point={x:number;y:number};
export type Pixels={width:number;height:number;data:Uint8ClampedArray};
function darkness(p:Pixels,x:number,y:number){const i=(Math.round(y)*p.width+Math.round(x))*4;return (p.data[i]+p.data[i+1]+p.data[i+2])/3<125;}
function findCorner(p:Pixels,right:boolean,bottom:boolean):Point{
 const w=Math.round(p.width*.15),h=Math.round(p.height*.15),ox=right?p.width-w:0,oy=bottom?p.height-h:0;
 const mask=new Uint8Array(w*h);for(let y=0;y<h;y++)for(let x=0;x<w;x++)mask[y*w+x]=darkness(p,ox+x,oy+y)?1:0;
 const queue=new Int32Array(w*h);let best:Point|null=null,bestScore=0;
 for(let i=0;i<mask.length;i++){
 if(!mask[i])continue;let head=0,tail=1;queue[0]=i;mask[i]=0;
 let minX=w,minY=h,maxX=0,maxY=0,sumX=0,sumY=0;
 while(head<tail){const at=queue[head++],x=at%w,y=Math.floor(at/w);minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);sumX+=x;sumY+=y;
 for(const n of [x>0?at-1:-1,x+1<w?at+1:-1,y>0?at-w:-1,y+1<h?at+w:-1])if(n>=0&&mask[n]){mask[n]=0;queue[tail++]=n;}}
 const bw=maxX-minX+1,bh=maxY-minY+1,fill=tail/(bw*bh),ratio=bw/bh;
 if(bw<p.width*.006||bw>p.width*.05||ratio<.65||ratio>1.5||fill<.75)continue;
 const distance=Math.hypot((right?w-1-sumX/tail:sumX/tail),(bottom?h-1-sumY/tail:sumY/tail));const score=tail/(1+distance*.05);
 if(score>bestScore){bestScore=score;best={x:ox+sumX/tail,y:oy+sumY/tail};}
 }
 if(!best)throw Error("alignment");return best;
}
export function alignFollowup(p:Pixels){
 if(p.width<800||p.height<550||p.width/p.height<1.1||p.width/p.height>1.8)throw Error("orientation");
 const [tl,tr,bl,br]=[findCorner(p,false,false),findCorner(p,true,false),findCorner(p,false,true),findCorner(p,true,true)];
 if(tr.x-tl.x<p.width*.65||br.x-bl.x<p.width*.65||bl.y-tl.y<p.height*.65||br.y-tr.y<p.height*.65)throw Error("alignment");
 // Project a flat sheet through the four corner fiducials, including keystone.
 const ax=tr.x-br.x,ay=tr.y-br.y,bx=bl.x-br.x,by=bl.y-br.y;
 const cx=tl.x-tr.x+br.x-bl.x,cy=tl.y-tr.y+br.y-bl.y,det=ax*by-bx*ay;
 if(Math.abs(det)<.2*p.width*p.height)throw Error("alignment");
 const g=(cx*by-bx*cy)/det,h=(ax*cy-cx*ay)/det;
 const map=(x:number,y:number)=>{
  const u=(x-25)/1550,v=(y-25)/1080,d=1+g*u+h*v;
  return {x:(tl.x*(1-u-v)+tr.x*(1+g)*u+bl.x*(1+h)*v)/d,
          y:(tl.y*(1-u-v)+tr.y*(1+g)*u+bl.y*(1+h)*v)/d};
 };
 const sample=(x:number,y:number,r:number)=>{let count=0,ink=0;for(let dy=-r;dy<=r;dy++)for(let dx=-r;dx<=r;dx++){if(dx*dx+dy*dy>r*r)continue;const a=map(x+dx,y+dy);if(a.x<0||a.x>=p.width-1||a.y<0||a.y>=p.height-1)throw Error("alignment");count++;if(darkness(p,a.x,a.y))ink++;}return ink/count;};
 return {map,sample};
}
export function decodeSheetId(sample:ReturnType<typeof alignFollowup>["sample"]):string{
 let hex="";
 for(let i=0;i<128;i+=4){let digit=0;for(let j=0;j<4;j++){const q=bitPoint(i+j),v=sample(q.x,q.y,2);if(v>.15&&v<.7)throw Error("identity");digit=(digit<<1)|(v>=.7?1:0);}hex+=digit.toString(16);}
 return hex.slice(0,8)+"-"+hex.slice(8,12)+"-"+hex.slice(12,16)+"-"+hex.slice(16,20)+"-"+hex.slice(20);
}
function numericLayout(sample:ReturnType<typeof alignFollowup>["sample"]){
 const scores=levelSignature.map((_,i)=>{const {x,y}=signaturePoint(i);return sample(x,y,3);});
 if(scores.every(v=>v<.15))return false;
 if(!scores.every((v,i)=>levelSignature[i]?v>.65:v<.15))throw Error("layout");
 return true;
}
function readAlignedFollowup(p:Pixels,{map,sample}:ReturnType<typeof alignFollowup>,sheet:PaperSheet):Reading[]{
 if(numericLayout(sample))return sheet.roster.map((_,row)=>{
  const marks=blankMarks(),uncertain:GroupId[]=[];
  const cy=LEVEL_TOP+row*LEVEL_STEP+LEVEL_STEP/2;
  for(const g of levelGroups){
   if(g.id==="attendance"){
    marks.attendance=chooseMark(g.options.map((_,i)=>sample(attendanceX(i),cy,7)),g.options);
   }else{
    const width=g.w-22,height=LEVEL_STEP-18;
    const grey=new Uint8Array(width*height);
    let sum=0;
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
     const q=map(g.x+11+x,cy-height/2+y);
     const offset=(Math.round(q.y)*p.width+Math.round(q.x))*4;
     const light=(p.data[offset]*77+p.data[offset+1]*150+p.data[offset+2]*29)>>8;
     grey[y*width+x]=light;sum+=light;
    }
    const threshold=Math.min(192,.72*sum/grey.length);
    const level=readLevel(grey.map(v=>v<threshold?1:0),width,height);
    marks[g.id]=(g.options as readonly string[]).includes(level)?level:"";
   }
   if(!marks[g.id])uncertain.push(g.id);
  }
  return {marks,uncertain};
 });
 return sheet.roster.map((_,row)=>{const marks=blankMarks(),uncertain:GroupId[]=[];for(const g of groups){const v=chooseMark(g.options.map((_,i)=>sample(markX(g,i),ROW_Y+row*ROW_STEP,5)),g.options);marks[g.id]=v;if(!v)uncertain.push(g.id);}return {marks,uncertain};});
}
export function readFollowupPixels(p:Pixels,sheet:PaperSheet):Reading[]{
 const aligned=alignFollowup(p);
 if(decodeSheetId(aligned.sample)!==sheet.id.toLowerCase())throw Error("identity");
 return readAlignedFollowup(p,aligned,sheet);
}
/** Decode once, then accept only an exact issued sheet in the selected class/date. */
export function matchFollowupPixels(p:Pixels,sheets:readonly PaperSheet[]){
 const aligned=alignFollowup(p);
 const id=decodeSheetId(aligned.sample);
 const matches=sheets.filter(s=>s.id.toLowerCase()===id);
 if(matches.length!==1)throw Error("identity");
 const sheet=matches[0];
 return {sheet,readings:readAlignedFollowup(p,aligned,sheet)};
}
export async function withFollowupPixels<T>(image:Blob,turns:number,read:(pixels:ImageData)=>T):Promise<T>{
 const bmp=await createImageBitmap(image);const canvas=document.createElement("canvas");
 try{
 if(bmp.width*bmp.height>40_000_000)throw Error("image_too_large");
 const scale=Math.min(1,2200/Math.max(bmp.width,bmp.height));const w=Math.round(bmp.width*scale),h=Math.round(bmp.height*scale);const angle=((turns%4)+4)%4;
 canvas.width=angle%2?h:w;canvas.height=angle%2?w:h;
 const ctx=canvas.getContext("2d",{alpha:false});if(!ctx)throw Error("canvas");
 ctx.fillStyle="white";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.translate(canvas.width/2,canvas.height/2);ctx.rotate(angle*Math.PI/2);ctx.drawImage(bmp,-w/2,-h/2,w,h);
 return read(ctx.getImageData(0,0,canvas.width,canvas.height));
 }finally{bmp.close();canvas.width=0;canvas.height=0;}
}
export async function readFollowupImage(image:Blob,sheet:PaperSheet,turns=0){
 return withFollowupPixels(image,turns,p=>readFollowupPixels(p,sheet));
}
export async function matchFollowupImage(image:Blob,sheets:readonly PaperSheet[],turns=0){
 return withFollowupPixels(image,turns,p=>matchFollowupPixels(p,sheets));
}
// Re-align a single student's note cell for optional local OCR. Never save guesses.
export async function readFollowupNoteCandidates(image:Blob,sheet:PaperSheet,row:number,turns=0){
 if(!Number.isInteger(row)||row<0||row>=sheet.roster.length)throw Error("invalid_row");
 const note=await withFollowupPixels(image,turns,p=>{
  const {map,sample}=alignFollowup(p);
  if(decodeSheetId(sample)!==sheet.id.toLowerCase())throw Error("identity");
  const numeric=numericLayout(sample);
  const canvas=document.createElement("canvas");canvas.width=numeric?(NOTES_END-62)*3:510;canvas.height=numeric?222:180;
  const ctx=canvas.getContext("2d");if(!ctx)throw Error("canvas");
  const out=ctx.createImageData(canvas.width,canvas.height);
  for(let y=0;y<out.height;y++)for(let x=0;x<out.width;x++){
   const q=map(52+x/3,(numeric?LEVEL_TOP+6+row*LEVEL_STEP:ROW_Y-10+row*ROW_STEP)+y/3);
   const ix=Math.min(p.width-1,Math.max(0,Math.round(q.x))),iy=Math.min(p.height-1,Math.max(0,Math.round(q.y)));
   const from=(iy*p.width+ix)*4,to=(y*out.width+x)*4;
   out.data[to]=p.data[from];out.data[to+1]=p.data[from+1];out.data[to+2]=p.data[from+2];out.data[to+3]=255;
  }
  ctx.putImageData(out,0,0);
  return new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>{canvas.width=0;canvas.height=0;b?resolve(b):reject(Error("canvas"));},"image/png"));
 });
 const {readRegistrationFields}=await import("./registration-reader");
 return readRegistrationFields(note,[{field:"previousSchool",region:{x:0,y:0,width:1,height:.5}},{field:"previousSchool",region:{x:0,y:.5,width:1,height:.5}}],"handwriting");
}
export async function digestFollowup(image:Blob){return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",await image.arrayBuffer())),n=>n.toString(16).padStart(2,"0")).join("");}
