import { effectivePassage, studyMode, toBounds, type StudyModes } from "@/lib/class-study-modes";
import { PacketPrint,PacketDownloads } from "@/components/PaperPacket";
import { archiveScan,checkedJpeg,type ArchiveScan,type SupplementReading } from "@/lib/paper-catchup-scan";
import { usePageWork, useWork } from "@/contexts/WebWork";
import { useEffect,useRef,useState } from "react";
import { Printer,ScanLine,FileCheck2,ClipboardList,RotateCw,CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/contexts/AuthContext";
import { useLocale } from "@/contexts/LocaleContext";
import { getSupabaseClient } from "@/lib/supabase";
import { QURAN_SURAHS } from "@/lib/memorization";
import { levelGroups as groups,matchFollowupImage,readFollowupNoteCandidates,digestFollowup,type PaperSheet,type Marks,type GroupId } from "@/lib/paper-followup";
import PaperFollowupForm from "@/components/PaperFollowupForm";
import PaperHifzCatchup from "@/components/PaperHifzCatchup";
import { paperCatchupAttemptsValid,type PaperCatchupAttempt } from "@/lib/paper-hifz-catchup";
import { weeklyDates,prepareWeeklySheets } from "@/lib/paper-followup-week";
import { savePaperArchive,downloadPaperArchive } from "@/lib/paper-followup-archive";
import type { OpenPaperBatch } from "@/lib/paper-local-scan";

type ClassOption={studyModes?:StudyModes|null;id:string;name:string;branch:string;teachers:{id:string;name:string}[]};
type Workspace={classes:ClassOption[];sheets:PaperSheet[]};
type Passage={surah:string;start:string;end:string;notes:string;next:string;errors:string};
type Row={studentId:string;name:string;marks:Marks;uncertain:GroupId[];passages:Record<string,Passage>;attendanceNote:string;arrivalTime:string;conductNote:string;catchup?:PaperCatchupAttempt[]};
type Draft={
 date:string;classId:string;teacherId:string;selected:string;program:Record<string,Passage>;
 weekSelected:string[];weekTeacherId:string;pdfPage:number;digest:string;turns:number;
 attachmentDigests?:string[];reviewSheetId:string;rows:Row[]|null;shared:Record<string,Passage>;
};
const qGroups=groups.filter(g=>g.id!=="attendance"&&g.id!=="conduct");
const blankPassage=():Passage=>({surah:"",start:"",end:"",notes:"",next:"",errors:"0"});
const localDate=()=>new Intl.DateTimeFormat("sv-SE",{timeZone:"Africa/Algiers",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const statusLabels:Record<string,[string,string]>={present:["حاضر","Present"],absent:["غائب","Absent"],late:["متأخر","Late"],excused_absence:["غياب بعذر","Excused"],"5":["5 · ممتاز","5 · Excellent"],"4":["4 · جيد","4 · Good"],"3":["3 · حسن","3 · Fair"],"2":["2 · متوسط","2 · Average"],"1":["1 · يعيد","1 · Repeat"],fail:["لم يستظهر / لم يراجع","Not memorized / revised"],skip:["لم يقيّم","Not assessed"]};
const field="w-full min-w-0 rounded-lg border bg-background p-2 text-sm";
const evaluated=(v:string)=>!!v&&v!=="skip";
const validPassage=(v:Passage|undefined)=>{if(!v)return false;const max=QURAN_SURAHS.find(s=>s.number===Number(v.surah))?.ayahCount??0;return !!v.start&&!!v.end&&Number.isInteger(Number(v.start))&&Number.isInteger(Number(v.end))&&Number(v.start)>=1&&Number(v.end)>=Number(v.start)&&Number(v.end)<=max&&Number.isInteger(Number(v.errors))&&Number(v.errors)>=0&&Number(v.errors)<=100;};
export default function SmartPaperFollowup(){
 const {school}=useAuth();const {locale}=useLocale();const ar=locale==="ar";const tr=(a:string,b:string)=>ar?a:b;
 const page=usePageWork(),work=useWork();
 const [saved]=useState(()=>page.get<Draft>("draft"));
 const [restored,setRestored]=useState(!saved);
 const [date,setDate]=useState(()=>saved?.date||localDate()),[classId,setClassId]=useState(saved?.classId??""),[teacherId,setTeacherId]=useState(saved?.teacherId??""),[workspace,setWorkspace]=useState<Workspace>({classes:[],sheets:[]}),[version,setVersion]=useState(0);
 const [selected,setSelected]=useState(saved?.selected??""),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(""),[message,setMessage]=useState("");
 const [scans,setScans]=useState<ArchiveScan[]>([]);
 const [sourcesValid,setSourcesValid]=useState(true);
 const [image,setImage]=useState<Blob|null>(null),[url,setUrl]=useState(""),[digest,setDigest]=useState(""),[turns,setTurns]=useState(0),[rows,setRows]=useState<Row[]|null>(null),[confirm,setConfirm]=useState(false);
 const [reviewSheetId,setReviewSheetId]=useState("");
 const [ocrNotes,setOcrNotes]=useState<Record<string,{text:string;confidence:number|null}[]>>({});
 const [program,setProgram]=useState<Record<string,Passage>>({});
 const [pdfTotal,setPdfTotal]=useState(0),[pdfPage,setPdfPage]=useState(1),[shared,setShared]=useState<Record<string,Passage>>({});
 const batch=useRef<OpenPaperBatch|null>(null);const printRef=useRef<HTMLDivElement>(null);
 const weekPrintRef=useRef<HTMLDivElement>(null);
 const [weekSelected,setWeekSelected]=useState<string[]>([]),[weekTeacherId,setWeekTeacherId]=useState(""),[weekSheets,setWeekSheets]=useState<PaperSheet[]>([]),[weekFailures,setWeekFailures]=useState<string[]>([]);
 const weekDays=weeklyDates(date);
 const chosen=workspace.classes.find(c=>c.id===classId)??workspace.classes[0];
 const teacher=chosen?.teachers.find(t=>t.id===teacherId)??chosen?.teachers[0];
 const sheets=workspace.sheets.filter(s=>s.classId===chosen?.id);
 const weekTeacher=chosen?.teachers.find(t=>t.id===weekTeacherId);

 const programGroups=qGroups.filter(g=>studyMode(chosen?.studyModes,g.id)!=="individual");
 const sheet=sheets.find(s=>s.id===selected)??sheets.find(s=>!s.committed)??sheets[0];
 useEffect(()=>{let live=true;setLoading(true);setWorkspace({classes:[],sheets:[]});setError("");if(!school?.id||!date){setLoading(false);return;}void(async()=>{try{const {data,error}=await getSupabaseClient().rpc("get_paper_followup_workspace",{target_school_id:school.id,target_date:date});if(error||!data)throw error??Error("invalid");if(live)setWorkspace(data as Workspace);}catch{if(live)setError(tr("تعذر تحميل كشوف المتابعة.","Unable to load follow-up sheets."));}finally{if(live)setLoading(false);}})();return()=>{live=false;};},[school?.id,date,version]);
 const sharedGroups=qGroups.filter(g=>studyMode(sheet?.studyModes,g.id)!=="individual");
 const grouped=(key:string)=>studyMode(sheet?.studyModes,key)==="group";
 const passageFor=(row:Row,key:string)=>effectivePassage(row.passages[key]??blankPassage(),studyMode(sheet?.studyModes,key),shared[key],sheet?.approvedProgram?.[key]);
 const forgetSource=()=>{void work?.file("catchup",null).catch(()=>undefined);void work?.file("followup",null).catch(()=>undefined);};
 const resetScope=()=>{
   setRows(null);setScans([]);setSourcesValid(true);setConfirm(false);setDigest("");setImage(null);setTurns(0);setPdfTotal(0);setPdfPage(1);
   setShared({});setProgram({});setReviewSheetId("");setOcrNotes({});void batch.current?.close();batch.current=null;
   setWeekSelected([]);setWeekTeacherId("");setWeekSheets([]);setWeekFailures([]);setSelected("");setMessage("");
   page.put("draft",undefined);forgetSource();
 };
 useEffect(()=>{
   if(restored||loading||!saved||!work||!workspace.classes.length)return;
   let active=true;
   const current=workspace.classes.find(c=>c.id===saved.classId);
   const restore=async()=>{
     if(!current||saved.date!==date){
       if(active){resetScope();setClassId("");setTeacherId("");}
       return;
     }
     setProgram(saved.program);
     setWeekSelected(saved.weekSelected.filter(d=>weekDays.includes(d)));
     if(current.teachers.some(t=>t.id===saved.weekTeacherId))setWeekTeacherId(saved.weekTeacherId);
     const target=sheets.find(s=>s.id===saved.selected);
     if(!saved.digest||!target||target.committed)return;
     const source=await work.file("followup");
     if(!active)return;
     if(!source)throw Error("missing");
     let restoredImage:Blob=source, restoredDigest:string;
     if(source.type==="application/pdf"){
       const {openPaperBatch}=await import("@/lib/paper-local-scan");
       const pdf=await openPaperBatch(source);
       try{
         const rendered=await pdf.render(saved.pdfPage);
         if(!active||rendered.digest!==saved.digest)throw Error("page_changed");
         restoredImage=rendered.image;restoredDigest=rendered.digest;
         batch.current=pdf;setPdfPage(saved.pdfPage);setPdfTotal(pdf.total);
       }catch(e){await pdf.close();throw e;}
     }else restoredDigest=await digestFollowup(source);
     if(!active||restoredDigest!==saved.digest)throw Error("source_changed");
     if(saved.reviewSheetId){
       const matched=await matchFollowupImage(restoredImage,[target],saved.turns);
       if(!active)return;
       if(matched.sheet.id!==saved.reviewSheetId||!saved.rows||saved.rows.length!==target.roster.length||
          !saved.rows.every((r,i)=>r.studentId===target.roster[i].id))throw Error("roster_changed");
       if(saved.attachmentDigests?.length){
         const savedScans=await work.file("catchup");
         const files:ArchiveScan[]=JSON.parse(await savedScans?.text()??"[]");
         if(files.length!==saved.attachmentDigests.length||files.some((s,i)=>s.sheetId!==target.id||s.digest!==saved.attachmentDigests?.[i]))throw Error("archive");
         for(const file of files)await checkedJpeg(file);
         if(!active)return;
         setScans(files);setSourcesValid(false);
       }
       setRows(saved.rows.map((r,i)=>({...r,name:target.roster[i].name})));
       setReviewSheetId(target.id);setShared(saved.shared);
     }
     setImage(restoredImage);setDigest(restoredDigest);setTurns(saved.turns);
     setMessage(tr("استعدنا مسودتك. راجع الدرجات قبل الاعتماد.","Draft restored. Review the grades before committing."));
   };
   setBusy(true);
   void restore().catch(()=>{if(active)setError(tr("تعذّر التحقق من المسودة. أعد اختيار الكشف الأصلي.","The draft could not be verified. Select the original file again."));})
     .finally(()=>{if(active){setRestored(true);setBusy(false);}});
   return ()=>{active=false;};
 },[loading,workspace,restored,saved,work,date]);
 useEffect(()=>{
   if(!restored||!chosen||busy||loading||!date)return;
   page.put("draft",{attachmentDigests:scans.map(s=>s.digest),date,classId:chosen.id,teacherId:teacher?.id??"",selected:sheet?.id??"",program,
      weekSelected,weekTeacherId,pdfPage,digest:sheet?.committed?"":digest,turns,
      rows:sheet?.committed?null:rows,reviewSheetId:sheet?.committed?"":reviewSheetId,shared} satisfies Draft);
 },[restored,chosen,teacher,busy,loading,date,sheet,program,weekSelected,weekTeacherId,pdfPage,digest,turns,rows,reviewSheetId,shared,scans,page]);
 useEffect(()=>{if(!image){setUrl("");return;}const u=URL.createObjectURL(image);setUrl(u);return()=>URL.revokeObjectURL(u);},[image]);
 useEffect(()=>()=>{void batch.current?.close();},[]);
 const report=(e:unknown)=>{const code=String((e as {message?:string})?.message??e);setError(code.includes("PAPER_SHARED_PASSAGE_CONFLICT")?tr("سبق اعتماد مقطع مختلف في صفحة أخرى. حدّث الصفحة وراجع المقرر المشترك.","A different passage was approved on another page. Reload and check the shared passage."):code.includes("EXISTING")||code.includes("CONFLICT")||code.includes("PAPER_CATCHUP_SOURCE_CHANGED")||code.includes("duplicate key")?tr("يوجد سجل سابق أو تعارض. لم يُعتمد الكشف؛ راجع السجلات الأصلية.","Existing record or conflict. Nothing was committed; review original records."):code.includes("ROSTER")?tr("تغيرت قائمة الحلقة. راجع الإدارة قبل الاعتماد.","The roster changed. Review before approval."):tr("تعذر تنفيذ العملية. تحقق من البيانات والصلاحيات.","Operation failed. Check data and permissions."));};
 const issue=async()=>{if(!chosen||!teacher||!school?.id||busy)return;setBusy(true);setError("");setMessage("");try{const {data,error}=await getSupabaseClient().rpc("issue_paper_followup_sheets",{target_school_id:school.id,target_class_id:chosen.id,target_teacher_id:teacher.id,target_date:date,target_program:Object.fromEntries(Object.entries(program).filter(([k,p])=>studyMode(chosen.studyModes,k)!=="individual"&&validPassage(p)).map(([k,p])=>[k,{surah:Number(p.surah),start:Number(p.start),end:Number(p.end)}]))});if(error)throw error;setMessage(tr("تم تجهيز الكشوف للطباعة: ","Sheets ready for printing: ")+data);setVersion(v=>v+1);}catch(e){report(e);}finally{setBusy(false);}};
 const prepareWeek=async()=>{if(!school?.id||!chosen||!weekTeacher||busy||loading||!weekSelected.length)return;
  const schoolId=school.id, classId=chosen.id, teacherId=weekTeacher.id;
  const dates=weekDays.filter(d=>weekSelected.includes(d));if(!dates.length)return;
  setBusy(true);setWeekSheets([]);setWeekFailures([]);setError("");setMessage("");
  try{
   const client=getSupabaseClient();
   const readDate=async(d:string)=>{const {data,error}=await client.rpc("get_paper_followup_workspace",{target_school_id:schoolId,target_date:d});if(error||!data)throw error??Error("workspace");return (data as Workspace).sheets.filter(s=>s.classId===classId);};
   const issueDate=async(d:string)=>{const {error}=await client.rpc("issue_paper_followup_sheets",{target_school_id:schoolId,target_class_id:classId,target_teacher_id:teacherId,target_date:d,target_program:{}});if(error)throw error;};
   const result=await prepareWeeklySheets(date,dates,readDate,issueDate);
   setWeekSheets(result.sheets);setWeekFailures(result.failures);setVersion(v=>v+1);
  }catch(e){report(e);}finally{setBusy(false);}
 };
 const print=(source=printRef.current)=>{if(!source)return;const w=window.open("","_blank");if(!w){setError(tr("اسمح بالنوافذ المنبثقة للطباعة.","Allow pop-ups for printing."));return;}const doc=w.document;doc.title="QuranOS — Paper follow-up";const style=doc.createElement("style");style.textContent="@page{size:A4 landscape;margin:7mm}body{margin:0;background:white;color:black}svg{display:block;width:auto;height:194mm;max-width:100%;margin:0 auto;break-after:page;break-inside:avoid}svg:last-child{break-after:auto}";doc.head.appendChild(style);for(const svg of source.querySelectorAll("svg"))doc.body.appendChild(doc.importNode(svg,true));w.opener=null;w.focus();w.print();};
 const clearScan=()=>{setReviewSheetId("");setRows(null);setScans([]);setSourcesValid(true);setConfirm(false);setDigest("");setImage(null);setTurns(0);setOcrNotes({});setError("");};
 const loadFile=async(file:File)=>{if(busy||loading||!sheets.length)return;setBusy(true);clearScan();setPdfTotal(0);setPdfPage(1);try{await batch.current?.close();batch.current=null;if(file.size>20*1024*1024)throw Error("size");if(file.type==="application/pdf"||file.name.toLowerCase().endsWith(".pdf")){const {openPaperBatch}=await import("@/lib/paper-local-scan");const b=await openPaperBatch(file);batch.current=b;setPdfTotal(b.total);const p=await b.render(1);setImage(p.image);setDigest(p.digest);}else{if(!["image/jpeg","image/png","image/webp"].includes(file.type))throw Error("format");setImage(file);setDigest(await digestFollowup(file));}void work?.file("followup",file).catch(()=>setError(tr("تعذّر حفظ الملف على هذا الجهاز.","Could not save the file on this device.")));}catch{setError(tr("تعذر فتح الملف. استخدم PDF أو JPG أو PNG أو WebP واضحًا.","Unable to open file. Use a clear PDF, JPG, PNG or WebP."));}finally{setBusy(false);}};
 const changePage=async(n:number)=>{if(!batch.current||busy)return;setBusy(true);clearScan();setPdfPage(n);try{const p=await batch.current.render(n);setImage(p.image);setDigest(p.digest);}catch{setError(tr("تعذر فتح الصفحة.","Unable to open page."));}finally{setBusy(false);}};
 const recognize=async()=>{if(!image||!sheets.length||!digest||busy||loading)return;setBusy(true);setRows(null);setScans([]);setSourcesValid(true);setReviewSheetId("");setOcrNotes({});setShared({});setConfirm(false);setError("");setMessage("");try{const match=await matchFollowupImage(image,sheets,turns);const matched=match.sheet;setSelected(matched.id);if(matched.committed){setReviewSheetId(matched.id);setMessage(tr("هذا الكشف معتمد مسبقًا، ولن يُسجل مرة أخرى.","This sheet is already committed and will not be imported again."));return;}setReviewSheetId(matched.id);
 if(matched.studyModes)setShared(Object.fromEntries(Object.entries({...matched.program,...matched.approvedProgram})
   .filter(([k])=>studyMode(matched.studyModes,k)==="group").map(([k,p])=>[k,{...blankPassage(),...toBounds(p)}])));
 setRows(matched.roster.map((s,i)=>({studentId:s.id,name:s.name,...match.readings[i],passages:Object.fromEntries(Object.entries(matched.program??{}).filter(([k])=>!studyMode(matched.studyModes,k)).map(([k,p])=>[k,{...blankPassage(),surah:String(p.surah),start:String(p.start),end:String(p.end)}])),attendanceNote:"",arrivalTime:"",conductNote:""})));setMessage(tr("تم التعرف على الكشف تلقائيًا: ","Sheet matched automatically: ")+matched.page+"/"+matched.total);}catch{setError(tr("تعذر مطابقة الكشف. تحقق من الرقم والاتجاه وظهور العلامات السوداء الأربع، ثم أعد المسح.","Sheet could not be matched. Check identity, orientation and all four black markers, then rescan."));}finally{setBusy(false);}};
 const retryArchive=async()=>{if(!school?.id||!sheet?.committed||!image||!digest||reviewSheetId!==sheet.id||busy||loading)return;setBusy(true);setError("");setMessage("");try{await savePaperArchive(school.id,sheet.id,digest,image);setMessage(tr("تم حفظ نسخة الكشف في الأرشيف الخاص.","Scan saved in the private archive."));}catch(e){setError(String((e as {message?:string})?.message??e).includes("archive_source_mismatch")?tr("هذه النسخة لا تطابق الملف المعتمد سابقًا. استخدم الملف الأصلي نفسه.","This source does not match the approved file. Use the exact original file."):tr("تعذرت أرشفة الكشف. لم تُعدّل السجلات المعتمدة.","Unable to archive the sheet. Approved records were not changed."));}finally{setBusy(false);}};
 const downloadArchive=async()=>{if(!school?.id||!sheet?.committed||busy||loading)return;setBusy(true);setError("");setMessage("");try{if(!await downloadPaperArchive(school.id,sheet.id))setMessage(tr("لا توجد نسخة مؤرشفة لهذا الكشف. ارفع الملف الأصلي نفسه ثم اقرأ التأشيرات لإرفاقه.","No archived copy exists. Upload the exact original file and read marks to attach it."));}catch{setError(tr("تعذر تنزيل الكشف المؤرشف.","Unable to download the archived sheet."));}finally{setBusy(false);}};
 const readNotes=async(i:number)=>{if(!image||!sheet||reviewSheetId!==sheet.id||!rows||busy||loading)return;const id=rows[i]?.studentId;if(!id)return;setBusy(true);setError("");try{const candidates=await readFollowupNoteCandidates(image,sheet,i,turns);setOcrNotes(prev=>({...prev,[id]:candidates.map(c=>({text:c.text,confidence:c.confidence}))}));}catch{setError(tr("تعذرت قراءة الملاحظة؛ انقلها يدويًا من الكشف.","Note recognition failed; transcribe it manually from the sheet."));}finally{setBusy(false);}};
 const patchRow=(i:number,fn:(r:Row)=>Row)=>{if(busy)return;setConfirm(false);setRows(prev=>prev?.map((r,n)=>n===i?fn(r):r)??null);};
 const patchPassage=(i:number,k:string,v:Partial<Passage>)=>patchRow(i,r=>({...r,passages:{...r.passages,[k]:{...(r.passages[k]??blankPassage()),...v}}}));
 const applyShared=(k:string)=>{if(busy)return;const p=shared[k];if(!validPassage(p))return;setConfirm(false);setRows(prev=>prev?.map(r=>evaluated(r.marks[k as GroupId])?{...r,passages:{...r.passages,[k]:{...(r.passages[k]??blankPassage()),surah:p.surah,start:p.start,end:p.end}}}:r)??null);};
 const ready=!loading&&!!sheet&&!sheet.committed&&reviewSheetId===sheet.id&&!!rows?.length&&rows.length===sheet.roster.length&&rows.every((r,i)=>r.studentId===sheet.roster[i].id)&&rows.every(r=>groups.every(g=>(g.options as readonly string[]).includes(r.marks[g.id]))&&((r.marks.attendance==="present"||r.marks.attendance==="late")||[...qGroups.map(g=>g.id),"conduct"].every(k=>r.marks[k as GroupId]==="skip"))&&qGroups.every(g=>!evaluated(r.marks[g.id])||validPassage(passageFor(r,g.id))));
 const importScans=(next:ArchiveScan[],entries:SupplementReading["attempts"],remove?:number)=>{
   setScans(next);setConfirm(false);
   setRows(prev=>prev?.map(row=>({...row,catchup:[
     ...(row.catchup??[]).filter(a=>!remove||a.scanPage!==remove),
     ...entries.filter(e=>e.studentId===row.studentId).map(e=>e.attempt)
   ]}))??null);
   void work?.file("catchup",next.length?new File([JSON.stringify(next)],"catchup.json",{type:"application/json"}):null)
      .catch(()=>setError(tr("تعذّر حفظ الملف على هذا الجهاز.","Could not save the file on this device.")));
 };
 const catchupReady=sourcesValid&&!!sheet&&!!rows&&rows.every(r=>{const p=passageFor(r,"new_hifz");return paperCatchupAttemptsValid(r.catchup??[],sheet.date,r.marks.attendance,evaluated(r.marks.new_hifz)&&p?{surah:Number(p.surah),start:Number(p.start),end:Number(p.end)}:undefined);});
 const submit=async()=>{if(!catchupReady||!ready||!confirm||!school?.id||!sheet||!digest||!rows||busy)return;setBusy(true);setError("");try{const payload=rows.map(r=>({studentId:r.studentId,attendance:r.marks.attendance,arrivalTime:r.marks.attendance==="late"?r.arrivalTime:"",attendanceNote:r.attendanceNote,conduct:evaluated(r.marks.conduct)?Number(r.marks.conduct):null,conductNote:r.conductNote,...(r.catchup?.length?{catchup:r.catchup}:{}),quran:qGroups.filter(g=>evaluated(r.marks[g.id])).map(g=>{const mark=r.marks[g.id],p=passageFor(r,g.id),revision=g.id==="near_revision"||g.id==="distant_revision";return {kind:g.id,rating:mark==="fail"?1:Number(mark),result:revision?(mark==="fail"?"not_revised":"revised"):(mark==="fail"?"not_memorized":"memorized"),surah:Number(p.surah),start:Number(p.start),end:Number(p.end),notes:p.notes,next:p.next,errors:Number(p.errors)};})}));
 const packet=!!scans.length||rows.some(r=>r.catchup?.length);
 if(!image)throw Error("archive_missing");
 const extra=packet?{target_scans:[await archiveScan(image,turns,{sheetId:sheet.id,page:0,fingerprint:digest.slice(0,20)}),...scans]}:{};
 const {data,error}=await getSupabaseClient().rpc(packet?"commit_paper_hifz_packet":"commit_paper_followup_sheet",{target_school_id:school.id,target_sheet_id:sheet.id,target_digest:digest,target_rows:payload,...extra});
 if(error)throw error;
 try{
   const channel=new BroadcastChannel("qos-hifz");
   channel.postMessage({schoolId:school.id,classId:sheet.classId,date:sheet.date});channel.close();
 }catch{/* Teacher panel also checks on focus and while visible. */}
 forgetSource();setMessage(tr("تم اعتماد الكشف بنجاح: ","Sheet committed: ")+data.attendance+" / "+data.quran+" / "+data.conduct+(data.catchup?(" — "+tr("المستدرك: ","Catch-up: ")+data.catchup):""));setRows(null);setScans([]);setSourcesValid(true);setReviewSheetId(sheet.id);setConfirm(false);setSelected(sheet.id);
 try{if(!image)throw Error("archive_missing");if(!packet)await savePaperArchive(school.id,sheet.id,digest,image);setMessage(prev=>prev+" — "+tr("تم حفظ نسخة الكشف في الأرشيف الخاص.","Scan saved in the private archive."));}
 catch{setError(tr("اعتمدت السجلات بنجاح، لكن تعذرت الأرشفة. أعد محاولة حفظ النسخة دون إعادة تسجيل الحضور والحفظ.","Records were committed, but archiving failed. Retry saving the scan without importing records again."));}
 setVersion(v=>v+1);}catch(e){report(e);}finally{setBusy(false);}};
 const passageFields=(p:Passage,change:(v:Partial<Passage>)=>void)=><div className="grid grid-cols-2 gap-2 sm:grid-cols-4"><label className="col-span-2 text-xs">{tr("السورة","Surah")}<select className={field} disabled={busy} value={p.surah} onChange={e=>change({surah:e.target.value,start:"",end:""})}><option value="">{tr("اختر السورة","Select surah")}</option>{QURAN_SURAHS.map(s=><option key={s.number} value={s.number}>{s.name}</option>)}</select></label><label className="text-xs">{tr("من الآية","From verse")}<Input disabled={busy} type="number" min={1} value={p.start} onChange={e=>change({start:e.target.value})}/></label><label className="text-xs">{tr("إلى الآية","To verse")}<Input disabled={busy} type="number" min={1} value={p.end} onChange={e=>change({end:e.target.value})}/></label></div>;
 return <div className="space-y-5">
 <div className="rounded-3xl bg-sidebar p-5 text-sidebar-foreground"><ClipboardList size={30}/><h1 className="mt-2 text-2xl font-bold">{tr("المتابعة الورقية الذكية","Smart paper follow-up")}</h1><p className="mt-2 text-sm opacity-85">{tr("اطبع كشف الحلقة، استورد التأشيرات، راجع الملاحظات والمقاطع، ثم اعتمد السجلات الأصلية دفعة واحدة.","Print the class sheet, read the marks, review passages and notes, then commit the original records together.")}</p><div className="mt-4 grid grid-cols-3 gap-2 text-center text-xs">{[["1","الطباعة","Print"],["2","المسح والمراجعة","Scan and review"],["3","الاعتماد","Commit"]].map(([n,a,b])=><div key={n} className="rounded-xl border border-white/25 p-2"><p className="text-lg font-bold">{n}</p>{tr(a,b)}</div>)}</div></div>
 {work&&<div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-muted/30 px-4 py-2 text-sm">
  <span>{tr("تُحفظ المسودة مشفّرة لهذا الحساب على هذا الجهاز لمدة 7 أيام.","Drafts are encrypted for this account on this device for 7 days.")}</span>
  <Button variant="outline" size="sm" disabled={loading||busy} onClick={()=>{
    if(!window.confirm(tr("مسح المسودة المحلية والبدء من جديد؟ تبقى السجلات المعتمدة محفوظة.","Discard this local draft? Committed records will stay intact.")))return;
    resetScope();setDate(localDate());setClassId("");setTeacherId("");setError("");setRestored(true);
  }}>{tr("مسح المسودة","Discard draft")}</Button>
 </div>}
 <Card className="space-y-3 p-4"><div className="grid gap-3 sm:grid-cols-3"><label className="text-sm">{tr("تاريخ الحصة","Session date")}<Input type="date" value={date} disabled={busy} onChange={e=>{resetScope();setDate(e.target.value);}}/></label><label className="text-sm">{tr("الحلقة","Class")}<select className={field} disabled={busy||loading} value={chosen?.id??""} onChange={e=>{resetScope();setClassId(e.target.value);setTeacherId("");}}>{workspace.classes.map(c=><option key={c.id} value={c.id}>{c.branch} — {c.name}</option>)}</select></label><label className="text-sm">{tr("المعلم","Teacher")}<select className={field} disabled={busy||loading||!!sheets.length} value={teacher?.id??""} onChange={e=>setTeacherId(e.target.value)}>{chosen?.teachers.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label></div>
 {!sheets.length&&chosen?.studyModes&&<p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">{tr("تظهر المقاطع الجماعية أعلى الكشف، وتُكتب المقاطع الفردية بجانب كل تلميذ.","Shared passages appear at the top. Enter individual passages beside each student.")}</p>}
 {!sheets.length&&programGroups.length>0&&<details open={!!chosen?.studyModes||Object.keys(program).length>0} className="rounded-xl border p-3"><summary className="cursor-pointer font-semibold">{tr("برنامج الحصة قبل الطباعة (اختياري)","Session program before printing (optional)")}</summary><p className="mt-2 text-xs text-muted-foreground">{tr("المقاطع المحددة تُطبع وتُستعاد تلقائيًا عند مسح الكشف.","Selected passages are printed and restored automatically on scanning.")}</p><div className="mt-3 grid gap-3 sm:grid-cols-2">{programGroups.map(g=><div key={g.id} className="rounded-lg border p-2"><p className="mb-2 text-sm font-semibold">{tr(g.ar,g.en)}</p>{passageFields(program[g.id]??blankPassage(),v=>setProgram(prev=>({...prev,[g.id]:{...(prev[g.id]??blankPassage()),...v}})))}</div>)}</div></details>}
 <div className="flex flex-wrap gap-2"><Button disabled={busy||loading||!teacher||!!sheets.length||Object.entries(program).some(([key,p])=>studyMode(chosen?.studyModes,key)!=="individual"&&!!(p.surah||p.start||p.end)&&!validPassage(p))} onClick={()=>void issue()}><FileCheck2 size={18}/>{tr("تجهيز الكشوف","Generate sheets")}</Button><Button variant="outline" disabled={busy||!sheets.length} onClick={()=>print()}><Printer size={18}/>{tr("طباعة جميع الكشوف","Print all sheets")}</Button>{school?.id&&!!sheets.length&&<PacketPrint schoolId={school.id} school={school.name} sheets={sheets} ar={ar} disabled={busy||loading}/>}</div>
 {loading&&<p className="text-sm text-muted-foreground">{tr("جارٍ التحميل","Loading")}</p>}{sheets.length>0&&<div className="flex flex-wrap gap-2">{sheets.map(s=><Button key={s.id} size="sm" variant={sheet?.id===s.id?"default":"outline"} disabled={busy} onClick={()=>{if(sheet?.id===s.id)return;setSelected(s.id);setReviewSheetId("");setRows(null);setScans([]);setSourcesValid(true);setConfirm(false);setShared({});setOcrNotes({});}}>{s.committed&&<CheckCircle2 size={16}/>} {s.page}/{s.total}</Button>)}</div>}
 </Card>
 <Card className="space-y-3 p-4"><details open={weekSelected.length>0||!!weekTeacherId} className="space-y-3"><summary className="cursor-pointer font-semibold">{tr("الطباعة الأسبوعية للكشوف","Weekly sheet printing")}</summary>
 <p className="text-sm text-muted-foreground">{tr("حدد أيام الدراسة الفعلية خلال سبعة أيام من التاريخ المختار. الكشوف الموجودة تبقى كما هي، والجديدة تُجهّز دون مقرر موحد حتى لا يُنسخ مقرر يوم إلى يوم آخر.","Select actual study days within seven days of the selected date. Existing sheets are reused unchanged; new sheets have no preset passage so a daily program is not copied to other dates.")}</p>
 <label className="block text-sm">{tr("المعلم للكشوف الجديدة","Teacher for new sheets")}<select className={field} disabled={busy||loading} value={weekTeacherId} onChange={e=>{setWeekTeacherId(e.target.value);setWeekSheets([]);setWeekFailures([]);}}><option value="">{tr("اختر المعلم","Select teacher")}</option>{chosen?.teachers.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
 <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{weekDays.map(d=><label key={d} className="flex items-center gap-2 rounded-lg border p-2 text-sm"><input type="checkbox" disabled={busy||loading} checked={weekSelected.includes(d)} onChange={e=>{setWeekSelected(prev=>e.target.checked?[...prev,d]:prev.filter(x=>x!==d));setWeekSheets([]);setWeekFailures([]);}}/><span>{new Intl.DateTimeFormat(ar?"ar-DZ-u-nu-latn":"en-GB",{weekday:"short",day:"numeric",month:"short",timeZone:"UTC"}).format(new Date(d+"T00:00:00Z"))}</span></label>)}</div>
 <div className="flex flex-wrap gap-2"><Button variant="outline" disabled={busy||loading||!weekTeacher||!weekSelected.length} onClick={()=>void prepareWeek()}><FileCheck2 size={18}/>{tr("تجهيز كشوف الأيام المحددة","Prepare selected days")}</Button><Button variant="outline" disabled={busy||!weekSheets.length||!!weekFailures.length} onClick={()=>print(weekPrintRef.current)}><Printer size={18}/>{tr("طباعة الحزمة الأسبوعية","Print weekly packet")}</Button>{school?.id&&!!weekSheets.length&&<PacketPrint schoolId={school.id} school={school.name} sheets={weekSheets} ar={ar} disabled={busy||loading||!!weekFailures.length}/>}</div>
 {weekSheets.length>0&&<p role="status" className="text-sm">{tr("عدد الصفحات الجاهزة: ","Ready pages: ")}{weekSheets.length} — {Array.from(new Set(weekSheets.map(s=>s.date))).join(" / ")}</p>}
 {weekFailures.length>0&&<p role="alert" className="text-sm text-destructive">{tr("تعذر تجهيز بعض الأيام. أعد المحاولة قبل الطباعة؛ الكشوف التي جُهزت محفوظة ولن تتكرر.","Some dates failed. Retry before printing; already issued sheets are preserved and will not be duplicated.")} {weekFailures.join(" / ")}</p>}
 <div className="hidden" ref={weekPrintRef}>{weekSheets.map(s=><PaperFollowupForm key={s.id} sheet={s} schoolName={school?.name??"QuranOS"}/>)}</div>
 </details></Card>
 {error&&<p role="alert" className="rounded-xl border border-destructive bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}{message&&<p role="status" className="rounded-xl border p-3 text-sm">{message}</p>}
 {sheets.length>0&&<div className="hidden" ref={printRef}>{sheets.map(s=><PaperFollowupForm key={s.id} sheet={s} schoolName={school?.name??"QuranOS"}/>)}</div>}
 {sheet&&<Card className="space-y-3 p-4"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold">{sheet.className} — {sheet.teacherName} — {sheet.page}/{sheet.total}</h2>{sheet.committed&&<span className="font-semibold text-primary">{tr("معتمد","Committed")}</span>}</div><details><summary className="cursor-pointer text-sm">{tr("معاينة الكشف","Sheet preview")}</summary><div className="mt-2 overflow-hidden rounded-xl border"><PaperFollowupForm sheet={sheet} schoolName={school?.name??"QuranOS"}/></div></details>
 {!sheet.committed&&school?.id&&<PaperHifzCatchup key={sheet.id} schoolId={school.id} school={school.name} sheet={sheet} batch={batch.current} currentPage={pdfPage} setBusy={setBusy} onImport={importScans} scans={scans} onValidity={setSourcesValid} rows={reviewSheetId===sheet.id?rows:null} disabled={busy||loading} ar={ar} onChange={(studentId,catchup)=>{const i=rows?.findIndex(r=>r.studentId===studentId)??-1;if(i>=0)patchRow(i,r=>({...r,catchup}));}}/>}
 {sheet.committed&&<div className="space-y-2 rounded-xl border p-3"><p className="font-semibold text-sm">{tr("أرشيف الكشف المعتمد","Approved sheet archive")}</p><p className="text-xs text-muted-foreground">{tr("يحفظ الأرشيف الصورة المرفوعة أو صورة الصفحة من ملف PDF، ولا يغير السجلات المعتمدة.","The archive keeps the uploaded image or rendered PDF page without changing approved records.")}</p>{sheet.result?.scans?.length&&school?.id?<PacketDownloads sheet={sheet} schoolId={school.id} ar={ar}/>:<div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" disabled={busy||loading} onClick={()=>void downloadArchive()}>{tr("تنزيل النسخة المؤرشفة","Download archived scan")}</Button>{reviewSheetId===sheet.id&&image&&digest&&<Button size="sm" variant="outline" disabled={busy||loading} onClick={()=>void retryArchive()}>{tr("حفظ النسخة في الأرشيف","Save scan to archive")}</Button>}</div>}</div>}
 {sheets.length>0&&<><label className="block text-sm font-semibold">{tr("رفع كشف مصور أو PDF","Upload scanned sheet or PDF")}<Input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" disabled={busy} onChange={e=>{const f=e.target.files?.[0];if(f)void loadFile(f);e.target.value="";}}/></label><p className="text-xs text-muted-foreground">{tr("اكتب رقمًا واحدًا من 1 إلى 5 لكل تقييم. التقط الصورة كاملة مع العلامات الأربع. تُقرأ أيضًا الكشوف القديمة ذات الدوائر.","Write one digit from 1 to 5 per assessment. Include all four markers. Older sheets with bubbles are also supported.")}</p>
 {pdfTotal>1&&<div className="flex flex-wrap items-center gap-2"><select aria-label={tr("صفحة الملف","PDF page")} className={field+" flex-1"} disabled={busy||loading} value={pdfPage} onChange={e=>void changePage(Number(e.target.value))}>{Array.from({length:pdfTotal},(_,i)=><option key={i} value={i+1}>{i+1}/{pdfTotal}</option>)}</select><Button variant="outline" disabled={busy||loading||pdfPage>=pdfTotal} onClick={()=>void changePage(pdfPage+1)}>{tr("الصفحة التالية","Next page")}</Button></div>}
 {url&&<div className="space-y-2"><div className="flex max-h-80 items-center justify-center overflow-hidden rounded-lg border bg-white"><img src={url} alt={tr("الكشف المرفوع","Uploaded sheet")} className="max-h-80 max-w-full object-contain" style={{transform:`rotate(${turns*90}deg)`}}/></div><div className="flex gap-2"><Button disabled={busy} variant="outline" onClick={()=>{setTurns(v=>(v+1)%4);setReviewSheetId("");setRows(null);setScans([]);setSourcesValid(true);setOcrNotes({});setConfirm(false);}}><RotateCw size={16}/>{tr("تدوير","Rotate")}</Button><Button disabled={busy} onClick={()=>void recognize()}><ScanLine size={18}/>{tr("قراءة الحضور والدرجات","Read attendance and grades")}</Button></div></div>}</>}
 </Card>}
 {rows&&sheet&&reviewSheetId===sheet.id&&<>{sharedGroups.length>0&&<Card className="space-y-3 p-4"><h2 className="font-bold">{tr("المقرر المشترك","Shared passage")}</h2><p className="text-sm text-muted-foreground">{sheet.studyModes?tr("أدخل كل مقطع مرة واحدة. يُطبّق على المقيّمين فقط وتبقى نتائجهم مستقلة.","Enter each passage once. Only assessed students receive it and results remain individual."):tr("حدد المقطع المشترك لكل نوع، ثم عدل المقاطع الفردية حسب الورقة. الكتابة اليدوية تُراجع وتُنقل يدويًا.","Set a shared passage per type, then correct individual passages from the sheet. Handwriting is transcribed manually.")}</p>{sharedGroups.map(g=><details key={g.id} open={grouped(g.id)&&rows.some(r=>evaluated(r.marks[g.id]))} className="rounded-xl border p-3"><summary className="cursor-pointer font-semibold">{tr(g.ar,g.en)}</summary><div className="mt-2 space-y-2">{sheet.approvedProgram?.[g.id]?<p className="text-sm font-semibold">{tr("المقطع المعتمد في الصفحة السابقة","Passage approved on a previous page")} · {QURAN_SURAHS[sheet.approvedProgram[g.id].surah-1]?.name} {sheet.approvedProgram[g.id].start}–{sheet.approvedProgram[g.id].end}</p>:
 passageFields(shared[g.id]??blankPassage(),v=>{setConfirm(false);setShared(prev=>({...prev,[g.id]:{...(prev[g.id]??blankPassage()),...v}}))})}
 {!grouped(g.id)&&<Button variant="outline" size="sm" disabled={busy||!validPassage(shared[g.id])} onClick={()=>applyShared(g.id)}>{tr("تطبيق على المقيّمين","Apply to assessed students")}</Button>}</div></details>)}</Card>}
 {rows.map((r,i)=><Card key={r.studentId} className="space-y-3 p-4"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold">{i+1}. {r.name}</h3><Button size="sm" variant="outline" disabled={busy||!image} onClick={()=>void readNotes(i)}><ScanLine size={16}/>{tr("اقتراح قراءة الملاحظات","Suggest handwritten notes")}</Button></div>{ocrNotes[r.studentId]&&<div className="rounded-xl border bg-muted/40 p-3 text-sm"><p className="mb-2 font-semibold">{tr("نص مقترح غير معتمد — راجعه مع الورقة","Unapproved suggested text — verify against the sheet")}</p>{ocrNotes[r.studentId].map((n,j)=><p key={j} className="break-words"><span dir="auto">{n.text||"—"}</span> <span className="text-xs text-muted-foreground" dir="ltr">{n.confidence===null?"—":Math.round(n.confidence)+"%"}</span></p>)}</div>}<div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{groups.map(g=><label key={g.id} className={"rounded-lg p-2 text-xs "+(!r.marks[g.id]?"border border-destructive":"border")}>{tr(g.ar,g.en)}<select className={field} disabled={busy} value={r.marks[g.id]} onChange={e=>patchRow(i,prev=>({...prev,marks:{...prev.marks,[g.id]:e.target.value}}))}><option value="">{tr("يلزم المراجعة","Review required")}</option>{g.options.map(v=><option key={v} value={v}>{statusLabels[v]?.[ar?0:1]??v}</option>)}</select></label>)}</div>
 <div className="grid gap-2 sm:grid-cols-2"><label className="text-xs">{tr("ملاحظة الحضور","Attendance note")}<Input maxLength={500} value={r.attendanceNote} onChange={e=>patchRow(i,p=>({...p,attendanceNote:e.target.value}))}/></label>{r.marks.attendance==="late"&&<label className="text-xs">{tr("وقت الوصول","Arrival time")}<Input type="time" value={r.arrivalTime} onChange={e=>patchRow(i,p=>({...p,arrivalTime:e.target.value}))}/></label>}{evaluated(r.marks.conduct)&&<label className="text-xs">{tr("ملاحظة السلوك","Conduct note")}<Input maxLength={500} value={r.conductNote} onChange={e=>patchRow(i,p=>({...p,conductNote:e.target.value}))}/></label>}</div>
 {qGroups.filter(g=>evaluated(r.marks[g.id])).map(g=>{const p=passageFor(r,g.id);return <div key={g.id} className="space-y-2 rounded-xl border p-3"><p className="text-sm font-bold">{tr(g.ar,g.en)}</p>{grouped(g.id)?<p className="text-xs text-muted-foreground">{validPassage(p)?QURAN_SURAHS[Number(p.surah)-1]?.name+" "+p.start+"–"+p.end:tr("أكمل المقطع الجماعي أعلى القائمة.","Complete the shared passage above.")}</p>:passageFields(p,v=>patchPassage(i,g.id,v))}<label className="text-xs">{tr("عدد الأخطاء","Errors count")}<Input type="number" min={0} max={100} value={p.errors} onChange={e=>patchPassage(i,g.id,{errors:e.target.value})}/></label><label className="text-xs">{tr("ملاحظات المعلم","Teacher notes")}<textarea maxLength={1000} className={field} value={p.notes} onChange={e=>patchPassage(i,g.id,{notes:e.target.value})}/></label><label className="text-xs">{tr("التكليف القادم","Next assignment")}<Input maxLength={1000} value={p.next} onChange={e=>patchPassage(i,g.id,{next:e.target.value})}/></label></div>;})}
 </Card>)}
 <Card className="space-y-3 p-4"><p className="text-sm text-muted-foreground">{tr("لا تُعتمد الخانات الفارغة أو المقاطع الناقصة. الغائب لا يقيّم في الحفظ والسلوك. لن يُستبدل سجل موجود.","Blank marks and incomplete passages cannot be committed. Absent students are not assessed. Existing records are never overwritten.")}</p><label className="flex gap-2 text-sm"><input type="checkbox" disabled={busy||!ready||!catchupReady} checked={confirm} onChange={e=>setConfirm(e.target.checked)}/>{tr("راجعت الكشف الأصلي وأؤكد صحة جميع البيانات.","I reviewed the original sheet and confirm all data.")}</label>{!catchupReady&&<p role="alert" className="text-sm text-destructive">{tr("راجع مقاطع المستدرك والتقييمات. لا يجوز تقييم الغائب أو تسجيل مقطعين متداخلين في الحفظ الجديد.","Review catch-up ranges and grades. Absent students and overlapping new-hifz passages cannot be assessed.")}</p>}<Button disabled={!ready||!catchupReady||!confirm||busy} onClick={()=>void submit()}><FileCheck2 size={18}/>{tr("اعتماد الكشف وتسجيل المتابعة","Commit sheet and follow-up")}</Button></Card></>}
 </div>;
}
