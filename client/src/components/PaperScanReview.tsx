import {useEffect,useRef,useState} from "react";
import {Button} from "@/components/ui/button";
import {useLocale} from "@/contexts/LocaleContext";
import {checkedRegion,cropPaperImage,recognizePaperRegion,recognizePaperRegions,reviewedCandidateValue,type PaperCandidate,type PaperField,type PaperRegion,type ScannedPaperPage} from "@/lib/paper-local-scan";

export type PaperReviewedFields=Partial<Record<PaperField,string>>;
type Props={page:ScannedPaperPage;locked:boolean;onFields:(values:PaperReviewedFields)=>void;onPhoto:(file:File|null)=>void};
const fields:Record<PaperField,[string,string]>={firstName:["الاسم","First name"],lastName:["اللقب","Last name"],birthDate:["تاريخ الميلاد","Birth date"],previousSchool:["المؤسسة السابقة","Previous school"],guardianName:["اسم ولي الأمر","Guardian name"],guardianPhone:["هاتف ولي الأمر","Guardian phone"],guardianEmail:["بريد ولي الأمر","Guardian email"],guardianJob:["مهنة ولي الأمر","Guardian occupation"]};
const templateIds:Record<PaperField,string>={firstName:"first_name",lastName:"last_name",birthDate:"birth_date",previousSchool:"previous_school",guardianName:"guardian_name",guardianPhone:"guardian_phone",guardianEmail:"guardian_email",guardianJob:"guardian_job"};
function getTemplateRegion(id:string):PaperRegion{
 const sheet=document.querySelector<HTMLElement>(".smart-sheet");
 const field=sheet?.querySelector<HTMLElement>('[data-paper-field="'+id+'"]');
 const target=id==="student_photo"?field:field?.querySelector<HTMLElement>(".smart-writing");
 if(!sheet||!target)throw new Error("template_unavailable");
 const outer=sheet.getBoundingClientRect(),box=target.getBoundingClientRect();
 // QOS-PAPER-V1 is printed with 7mm page margins, a 196mm sheet and A4 paper.
 // These positions are proposals ONLY, requiring human confirmation on the actual scan.
 const pxPerMm=outer.width/196;
 if(pxPerMm<1)throw new Error("template_unavailable");
 const inset=id==="student_photo"?2/pxPerMm:0;
 return checkedRegion({
  x:(7+(box.left-outer.left)/pxPerMm+inset)/210,
  y:(7+(box.top-outer.top)/pxPerMm+inset)/297,
  width:(box.width/pxPerMm-2*inset)/210,
  height:(box.height/pxPerMm-2*inset)/297,
 });
}
function useBlobUrl(blob:Blob|null){
 const [url,setUrl]=useState("");
 useEffect(()=>{if(!blob){setUrl("");return;}const u=URL.createObjectURL(blob);setUrl(u);return()=>URL.revokeObjectURL(u);},[blob]);
 return url;
}

export default function PaperScanReview({page,locked,onFields,onPhoto}:Props){
 const {locale}=useLocale();
 const ar=locale==="ar",t=(a:string,b:string)=>ar?a:b;
 const url=useBlobUrl(page.image);
 const [field,setField]=useState<PaperField|"photo">("firstName");
 const [region,setRegion]=useState<PaperRegion>({x:.1,y:.1,width:.4,height:.1});
 const [candidate,setCandidate]=useState<PaperCandidate|null>(null);
 const [allCandidates,setAllCandidates]=useState<PaperCandidate[]>([]);
 const [progress,setProgress]=useState("");
 const [values,setValues]=useState<PaperReviewedFields>({});
 const [photo,setPhoto]=useState<Blob|null>(null);
 const photoUrl=useBlobUrl(photo);
 const [acceptedPhoto,setAcceptedPhoto]=useState(false);
 const [templateConfirmed,setTemplateConfirmed]=useState(false);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [point,setPoint]=useState<{x:number;y:number}|null>(null);
 const seq=useRef(0);
 useEffect(()=>{return()=>{seq.current+=1;};},[]);
 const update=(name:PaperField,value:string)=>{
  const next={...values,[name]:value};setValues(next);onFields(next);
 };
 const move=(name:keyof PaperRegion,n:number)=>{
  const v=Math.max(0,Math.min(1,n/100));
  const next={...region,[name]:v};
  if(name==="x")next.width=Math.min(next.width,1-next.x);
  if(name==="y")next.height=Math.min(next.height,1-next.y);
  if(name==="width")next.width=Math.min(v,1-next.x);
  if(name==="height")next.height=Math.min(v,1-next.y);
  if(next.width>=.005&&next.height>=.005)setRegion(next);
  setCandidate(null);if(field==="photo"){setPhoto(null);setAcceptedPhoto(false);onPhoto(null);}
 };
 const selectTemplate=()=>{
  try{setRegion(getTemplateRegion(field==="photo"?"student_photo":templateIds[field]));setCandidate(null);setError("");}
  catch{setError(t("تعذر تحديد منطقة القالب؛ حددها يدويًا.","Template position unavailable; select it manually."));}
 };
 const analyze=async()=>{
  if(locked||busy)return;
  const token=++seq.current;setBusy(true);setError("");setCandidate(null);
  try{
   if(field==="photo"){
    const crop=await cropPaperImage(page.image,region);
    if(token===seq.current){setPhoto(crop);setAcceptedPhoto(false);onPhoto(null);}
   }else{
    const result=await recognizePaperRegion(page.image,region,field);
    if(token===seq.current)setCandidate(result);
   }
  }catch{if(token===seq.current)setError(t("تعذر التحليل المحلي. حدد منطقة أوضح أو أدخل البيانات يدويًا.","Local analysis failed. Select a clearer region or enter the data manually."));}
  finally{if(token===seq.current)setBusy(false);}
 };
 const analyzeTemplate=async()=>{
  if(locked||busy||!templateConfirmed)return;
  const token=++seq.current;setBusy(true);setError("");setAllCandidates([]);setProgress("");
  try{
   const requests=(Object.keys(templateIds) as PaperField[]).map(field=>({field,region:getTemplateRegion(templateIds[field])}));
   const results=await recognizePaperRegions(page.image,requests,(done,total)=>{if(token===seq.current)setProgress(done+"/"+total);});
   if(token===seq.current)setAllCandidates(results);
   // A proposed crop still requires explicit visual approval.
   const crop=await cropPaperImage(page.image,getTemplateRegion("student_photo"));
   if(token===seq.current){setPhoto(crop);setAcceptedPhoto(false);onPhoto(null);}
  }catch{if(token===seq.current)setError(t("تعذر تحليل القالب بالكامل. استخدم استخراج الحقول منفردة.","Full template analysis failed. Read individual fields instead."));}
  finally{if(token===seq.current){setBusy(false);setProgress("");}}
 };
 const acceptPhoto=()=>{
  if(!photo||locked||busy)return;
  onPhoto(new File([photo],"student-photo.jpg",{type:"image/jpeg"}));setAcceptedPhoto(true);
 };
 const handlePoint=(event:React.PointerEvent<HTMLImageElement>)=>{
  if(locked||busy)return;
  const box=event.currentTarget.getBoundingClientRect();
  const p={x:Math.max(0,Math.min(1,(event.clientX-box.left)/box.width)),y:Math.max(0,Math.min(1,(event.clientY-box.top)/box.height))};
  if(!point){setPoint(p);return;}
  const next={x:Math.min(p.x,point.x),y:Math.min(p.y,point.y),width:Math.abs(p.x-point.x),height:Math.abs(p.y-point.y)};
  if(next.width>=.005&&next.height>=.005){setRegion(next);setCandidate(null);if(field==="photo"){setPhoto(null);setAcceptedPhoto(false);onPhoto(null);}}
  setPoint(null);
 };
 return <section className="space-y-3 rounded-xl border bg-white p-3 sm:p-4" aria-label={t("استخراج البيانات محليًا","Local field extraction")}>
  <h3 className="font-bold text-[#0B4738]">{t("استخراج البيانات والصورة من الصفحة","Extract fields and photo from page")}</h3>
  <p className="text-xs leading-6 text-amber-800">{t("قراءة OCR تجريبية؛ قد تخطئ في الخط اليدوي. لا تُحفظ النتائج ولا تُرسل الدعوة إلا بعد مراجعة الموظف. المعالجة على هذا الجهاز فقط.","Experimental OCR may misread handwriting. Results are not saved and invitations are not sent until staff review. Processing stays on this device.")}</p>
  <div className="grid gap-3 lg:grid-cols-2">
   <div className="min-w-0">
    <div className="relative mx-auto max-w-[500px] overflow-hidden border" dir="ltr">
     {url&&<img src={url} alt={t("الصفحة الممسوحة","Scanned page")} className="block h-auto w-full cursor-crosshair" onPointerUp={handlePoint} draggable={false}/>}
     <div aria-hidden="true" className="pointer-events-none absolute border-2 border-emerald-600 bg-emerald-400/10" style={{left:region.x*100+"%",top:region.y*100+"%",width:region.width*100+"%",height:region.height*100+"%"}}/>
    </div>
    <p className="mt-1 text-xs text-slate-600">{point?t("انقر الزاوية الثانية لتحديد المنطقة.","Choose the second corner.") : t("انقر زاويتين حول النص أو الصورة لضبط القص.","Click two corners around the text or photo.")}</p>
   </div>
   <div className="space-y-3 min-w-0">
    <label className="block text-sm">{t("الحقل المراد استخراجه","Field to extract")}
     <select disabled={busy||locked} value={field} onChange={e=>{setField(e.target.value as PaperField|"photo");setCandidate(null);setError("");}} className="mt-1 block w-full rounded-md border p-2">
      {Object.entries(fields).map(([key,labels])=><option key={key} value={key}>{labels[ar?0:1]}</option>)}
      <option value="photo">{t("صورة التلميذ","Student photo")}</option>
     </select>
    </label>
    <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={templateConfirmed} disabled={locked||busy} onChange={e=>setTemplateConfirmed(e.target.checked)}/>{t("هذه استمارة QOS-PAPER-V1 بنفس اللغة ومحاذاة A4. أريد اقتراح موقع الحقل.","This is a QOS-PAPER-V1 form in the same language, aligned to A4. Suggest the field position.")}</label>
    <div className="flex flex-wrap gap-2"><Button variant="outline" disabled={!templateConfirmed||busy||locked} onClick={selectTemplate}>{t("اقتراح منطقة الحقل","Suggest field region")}</Button>
    <Button variant="outline" disabled={!templateConfirmed||busy||locked} onClick={()=>void analyzeTemplate()}>{t("اقتراح جميع الحقول والصورة","Suggest all fields and photo")}</Button></div>
    {progress&&<p role="status" className="text-xs">{t("تقدم القراءة","Reading progress")}: {progress}</p>}
    <div className="grid grid-cols-2 gap-2" dir="ltr">
     {(["x","y","width","height"] as const).map(key=><label key={key} className="text-xs">{key}
      <input aria-label={key} type="range" min={0} max={100} step={.5} value={region[key]*100} disabled={busy||locked} onChange={e=>move(key,Number(e.target.value))} className="block w-full"/>
     </label>)}
    </div>
    <Button disabled={locked||busy} onClick={()=>void analyze()}>{busy?t("جارٍ التحليل المحلي...","Processing locally..."):field==="photo"?t("قص الصورة المحددة","Crop selected photo"):t("قراءة النص المحدد","Read selected text")}</Button>
    {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
    {allCandidates.length>0&&<div className="space-y-2 rounded-lg border p-3">
     <h4 className="text-sm font-bold">{t("نتائج القالب المقترحة","Template suggestions")}</h4>
     {allCandidates.map(item=><button key={item.field} type="button" disabled={locked||busy} onClick={()=>{setField(item.field);setRegion(item.region);setCandidate(item);}} className="block w-full rounded-md border p-2 text-start text-xs"><b>{fields[item.field][ar?0:1]}</b> · {item.confidence===null?"—":Math.round(item.confidence)+"%"}<span className="block break-all">{item.text||"—"}</span></button>)}
     <p className="text-xs text-amber-800">{t("اختر كل نتيجة وافحص موضعها وصححها ثم اعتمدها منفردة.","Select each suggestion, inspect its source region, correct and accept it separately.")}</p>
    </div>}
    {candidate&&<div className="rounded-lg border border-amber-300 bg-amber-50 p-3">
     <p className="text-xs">{t("اقتراح غير معتمد","Unverified suggestion")} · {t("درجة المحرك","Engine score")}: {candidate.confidence===null?"—":Math.round(candidate.confidence)+"%"}</p>
     <p className="my-2 break-all text-sm">{candidate.text||"—"}</p>
     <label className="block text-xs">{t("صحح النتيجة ثم اعتمدها في النموذج","Correct the result before accepting it")}
      <input className="mt-1 block w-full rounded-md border bg-white p-2 text-sm" disabled={locked} value={candidate.text} onChange={e=>setCandidate({...candidate,text:e.target.value})}/>
     </label>
     <Button className="mt-2" variant="outline" disabled={locked||!reviewedCandidateValue(candidate.field,candidate.text)} onClick={()=>update(candidate.field,reviewedCandidateValue(candidate.field,candidate.text))}>{t("اعتماد هذا الحقل للمراجعة","Use this reviewed field")}</Button>
    </div>}
    {photoUrl&&<div className="rounded-lg border p-3"><img src={photoUrl} alt={t("الصورة المقصوصة","Cropped photo")} className="mx-auto max-h-48 max-w-full object-contain"/>
     <Button variant="outline" className="mt-2" disabled={locked||busy||acceptedPhoto} onClick={acceptPhoto}>{acceptedPhoto?t("اعتُمدت الصورة","Photo accepted"):t("اعتماد الصورة بعد فحصها","Approve the reviewed photo")}</Button>
    </div>}
    {Object.keys(values).length>0&&<div className="space-y-2 rounded-lg border p-3">
     <h4 className="text-sm font-bold">{t("الحقول المعتمدة للمراجعة","Fields approved for review")}</h4>
     {Object.entries(values).map(([key,value])=><label key={key} className="block text-xs">{fields[key as PaperField][ar?0:1]}<input className="mt-1 block w-full rounded-md border p-2 text-sm" disabled={locked||busy} value={value} onChange={e=>update(key as PaperField,e.target.value)}/></label>)}
    </div>}
   </div>
  </div>
 </section>;
}
