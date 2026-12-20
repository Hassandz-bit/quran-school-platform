import { useWork, usePageWork } from "@/contexts/WebWork";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { ArrowLeft, Printer, FileText, ScanLine } from "lucide-react";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { useLocale } from "@/contexts/LocaleContext";
import { getInstitutionLogoUrl } from "@/lib/institution-settings";
import { SMART_PAPER_VERSION, smartPaperCopy, isSmartPaperPdf, registerPaperStudent, paperSubmissionIdFromDigest, PaperDuplicateStudentError, validPaperGuardianInvite } from "@/lib/smart-paper-registration";
import { fetchDocumentsAccess, listDocumentRecords, uploadDocument } from "@/lib/documents";
import { inviteGuardian, guardianInviteErrorMessage, GuardianInviteError, type GuardianRelationshipType } from "@/lib/guardians";
import type { StudentFormValues } from "@/lib/students";
import { getSupabaseClient } from "@/lib/supabase";
import AddStudentForm from "@/pages/AddStudentForm";
import type { OpenPaperBatch, ScannedPaperPage } from "@/lib/paper-local-scan";
import { enrollmentValues } from "@/lib/registration-values";
import type { PaperReviewedFields } from "@/components/PaperScanReview";
const PaperScanReview=lazy(()=>import("@/components/PaperScanReview"));

function Field({ id, label, wide = false }: { id: string; label: string; wide?: boolean }) {
 return <div data-paper-field={id} className={wide ? "smart-field smart-wide" : "smart-field"}><strong>{label}</strong><div className="smart-writing" /></div>;
}

export default function SmartPaperRegistration() {
 const { school } = useAuth();
 const work=useWork(),pageWork=usePageWork();
 type SavedScan={page:number;turns:number;digest:string;name:string;fields:PaperReviewedFields};
 const { locale, direction } = useLocale();
 const copy = smartPaperCopy[locale];
 const [, setLocation] = useLocation();
 const [file, setFile] = useState<File | null>(null);
 const batchRef=useRef<OpenPaperBatch|null>(null);
 const [scanPage,setScanPage]=useState<ScannedPaperPage|null>(null);
 const [scanLoading,setScanLoading]=useState(false);
 const [saving,setSaving]=useState(false);
 const [reading,setReading]=useState(false);
 const [turns,setTurns]=useState(0);
 const [reviewedFields,setReviewedFields]=useState<PaperReviewedFields>({});
 const [reviewedPhoto,setReviewedPhoto]=useState<File|null>(null);
 const [finishedPages,setFinishedPages]=useState<Record<number,string>>({});
 const [existingPages,setExistingPages]=useState<Record<number,string>>({});
 const [sourceName,setSourceName]=useState("");
 const scanErrorText=locale==="ar"?"تعذّرت قراءة الملف. استخدم صورة JPG أو PNG أو WebP حتى 24 ميغابكسل أو ملف PDF غير مشفر حتى 30 صفحة.":"Use a JPG, PNG or WebP photo up to 24 MP or an unencrypted PDF up to 30 pages.";
 const [url, setUrl] = useState("");
 const [error, setError] = useState(false);
 const [registeredId, setRegisteredId] = useState<string | null>(null);
 const [submitted, setSubmitted] = useState<StudentFormValues | null>(null);
 const [archiveStatus, setArchiveStatus] = useState<"idle"|"uploading"|"archived"|"failed">("idle");
 const [inviteStatus, setInviteStatus] = useState<"pending"|"sending"|"sent"|"failed">("pending");
 const [emailConfirmation, setEmailConfirmation] = useState("");
 const [emailApproved, setEmailApproved] = useState(false);
 const [intakeError, setIntakeError] = useState("");
 const [possibleDuplicateId, setPossibleDuplicateId] = useState<string | null>(null);
 const [singleStudentConfirmed, setSingleStudentConfirmed] = useState(false);
 const invitationKey = useRef(crypto.randomUUID());
 const input = useRef<HTMLInputElement>(null);
 const request = useRef(0);
 useEffect(() => {
  if (!file) { setUrl(""); return; }
  const objectUrl = URL.createObjectURL(file);
  setUrl(objectUrl);
  return () => URL.revokeObjectURL(objectUrl);
 }, [file]);
 useEffect(() => { return () => { request.current += 1; const batch=batchRef.current;batchRef.current=null;void batch?.close().catch(()=>undefined); }; }, []);
 const clearPageReview=()=>{
  setRegisteredId(null);setSubmitted(null);setArchiveStatus("idle");setInviteStatus("pending");
  setEmailConfirmation("");setEmailApproved(false);setSingleStudentConfirmed(false);
  setReading(false);setReviewedFields({});setReviewedPhoto(null);setIntakeError("");setPossibleDuplicateId(null);
  invitationKey.current=crypto.randomUUID();
 };
 const renderBatchPage=async(pageNumber:number,rotation:number)=>{
  const batch=batchRef.current;
  if(!batch||scanLoading||saving||inviteStatus==="sending"||(!registeredId&&singleStudentConfirmed)||(registeredId&&archiveStatus!=="archived"))return;
  const token=++request.current;
  setScanLoading(true);setError(false);
  try{
   const rendered=await batch.render(pageNumber,rotation);
   if(token!==request.current)return;
   clearPageReview();setReading(!rendered.blank);setScanPage(rendered);setFile(rendered.pdf);setTurns(rotation);
  }catch{
   if(token===request.current){setError(true);setIntakeError(scanErrorText);}
  }finally{if(token===request.current)setScanLoading(false);}
 };
 const restoreBatchProgress=async(batch:OpenPaperBatch)=>{
  if(!school?.id)return;
  try{
   const pages=await Promise.all(Array.from({length:batch.total},async(_,i)=>({page:i+1,digest:await batch.digestForPage(i+1)})));
   const keys=pages.map(p=>paperSubmissionIdFromDigest(p.digest));
   const result=await getSupabaseClient().from("students").select("id,paper_submission_id").eq("school_id",school.id).in("paper_submission_id",keys);
   if(result.error||batchRef.current!==batch)return;
   const existing:Record<number,string>={},archived:Record<number,string>={};
   for(const row of result.data??[]){
    const page=pages.find(p=>paperSubmissionIdFromDigest(p.digest)===row.paper_submission_id);
    if(!page)continue;
    existing[page.page]=String(row.id);
    const docs=await listDocumentRecords(school.id,"student",String(row.id)).catch(()=>[]);
    if(docs.some(d=>d.category==="registration_form"&&d.notes==="QOS-PAPER-SHA256:"+page.digest&&Boolean(d.objectPath)&&(d.status==="uploaded"||d.status==="verified")))archived[page.page]=String(row.id);
   }
   if(batchRef.current===batch){setExistingPages(old=>({...existing,...old}));setFinishedPages(old=>({...archived,...old}));}
  }catch{/* Recovery is advisory; the transactional RPC still prevents duplicate enrollment. */}
 };
 const selectFile = async (next: File | null,restore?:SavedScan) => {
  if (saving || scanLoading || (!registeredId&&singleStudentConfirmed) || (registeredId&&archiveStatus!=="archived") || inviteStatus==="sending") return;
  const token = ++request.current;
  const old=batchRef.current;batchRef.current=null;void old?.close().catch(()=>undefined);
  clearPageReview();setFile(null);setScanPage(null);setFinishedPages({});setExistingPages({});setTurns(0);setError(false);setSourceName(next?.name??"");
  if (!next){
   pageWork.clear();void work?.file("registration",null).catch(()=>undefined);return;
  }
  setScanLoading(true);
  let batch:OpenPaperBatch|null=null;
  try{
   // Some Android pickers omit the MIME type. The decoder still validates
   // the RIFF container and frame dimensions before opening the image.
   if((!next.type||next.type==="application/octet-stream")&&/\.webp$/i.test(next.name)){
    next=new File([next],next.name,{type:"image/webp",lastModified:next.lastModified});
   }
   if(next.type==="image/jpeg"||next.type==="image/png"||next.type==="image/webp"){
    const {openRegistrationPhoto}=await import("@/lib/registration-photo");
    batch=await openRegistrationPhoto(next);
   }else{
    if(!(await isSmartPaperPdf(next)))throw new Error("invalid_pdf");
    const {openPaperBatch}=await import("@/lib/paper-local-scan");
    batch=await openPaperBatch(next,{registrationInk:true});
   }
   const first=restore?await batch.render(restore.page,restore.turns):await batch.render(1);
   if(restore && first.digest!==restore.digest)throw Error("source_changed");
   if(token!==request.current){await batch.close();return;}
   batchRef.current=batch;
   if(restore){setTurns(restore.turns);setSourceName(restore.name);setReviewedFields(restore.fields);}
   else void work?.file("registration",next).catch(()=>setIntakeError(locale==="ar"?"تعذّر حفظ الملف على هذا الجهاز.":"Could not save the file on this device."));
   setReading(!first.blank);setScanPage(first);setFile(first.pdf);
   void restoreBatchProgress(batch);
  }catch{
   await batch?.close().catch(()=>undefined);
   if(token===request.current){setError(true);setIntakeError(scanErrorText);if(input.current)input.current.value="";}
  }finally{if(token===request.current)setScanLoading(false);}
 };
 useEffect(()=>{
  const saved=pageWork.get<SavedScan>("source");
  if(!work||!saved)return;
  let live=true;const initial=request.current;
  void work.file("registration").then(source=>{
    if(live&&source&&initial===request.current)void selectFile(source,saved);
  }).catch(()=>{if(live)setIntakeError(scanErrorText);});
  return ()=>{live=false;};
 },[pageWork,work]);
 useEffect(()=>{
   if(scanPage&&!scanLoading&&!registeredId)pageWork.put("source",{page:scanPage.page,turns,digest:scanPage.digest,name:sourceName,fields:reviewedFields} satisfies SavedScan);
 },[scanPage,scanLoading,registeredId,reviewedFields,sourceName,turns,pageWork]);
 const beforeCreate = async (values: StudentFormValues): Promise<boolean> => {
  setIntakeError("");
  if (reading || !singleStudentConfirmed) return false; setPossibleDuplicateId(null);
  if (!school?.id || !file || !scanPage || scanPage.blank || !(await isSmartPaperPdf(file))) {
   setIntakeError(locale === "ar" ? "اختر استمارة PDF صالحة قبل التسجيل." : "Choose a valid PDF form before registration.");
   return false;
  }
  try {
   const access = await fetchDocumentsAccess(school.id);
   const {data: branchDocuments, error: branchDocumentsError} = await getSupabaseClient().rpc("has_branch_permission",{
    target_school_id:school.id, target_branch_id:values.branchId, target_permission_code:"documents.manage",
   });
   if (!access.canManage || branchDocumentsError || branchDocuments !== true) {
    setIntakeError(locale === "ar" ? "لا توجد صلاحية لأرشفة وثيقة الطالب. اطلب تفعيل إدارة الوثائق." : "Document management permission is required to archive this PDF.");
    return false;
   }
   return true;
  } catch {
   setIntakeError(locale === "ar" ? "تعذر التحقق من صلاحيات المستندات. لم تُنشأ بيانات جديدة." : "Could not check document permissions. No new record was created.");
   return false;
  }
 };
 const createPaperStudent = async (values: StudentFormValues): Promise<string> => {
  if (!file || !scanPage || scanPage.blank || !school?.id) throw new Error("paper_pdf_missing");
  try {
   const digest = scanPage.digest;
   return await registerPaperStudent(school.id, values, paperSubmissionIdFromDigest(digest));
  } catch (error) {
   if (error instanceof PaperDuplicateStudentError) {
    setPossibleDuplicateId(error.studentId);
    setIntakeError(locale==="ar" ? "يبدو أن التلميذ مسجل من قبل. راجع ملفه." : "A possible duplicate student already exists. Review the record.");
   } else {
    setIntakeError(locale==="ar" ? "تعذر تأكيد الحفظ. لا تُنشئ سجلاً جديدًا يدويًا؛ أعد المحاولة بالملف نفسه فقط." : "Could not confirm the save. Retry with the same PDF to avoid creating a duplicate.");
   }
   throw error;
  }
 };
 const archiveStudentPdf = async (studentId: string) => {
  if (!school?.id || !file || !scanPage) return;
  setArchiveStatus("uploading");
  try {
   const digest=scanPage.digest;
   const marker="QOS-PAPER-SHA256:"+digest;
   const existing=await listDocumentRecords(school.id,"student",studentId);
   const alreadyArchived=existing.some(record=>record.category==="registration_form" && record.notes===marker && Boolean(record.objectPath) && (record.status==="uploaded"||record.status==="verified"));
   if(!alreadyArchived) await uploadDocument({schoolId:school.id, subjectType:"student", subjectId:studentId, category:"registration_form", file, notes:marker});
   setArchiveStatus("archived");
   setFinishedPages(old=>({...old,[scanPage.page]:studentId}));
   setExistingPages(old=>({...old,[scanPage.page]:studentId}));
  } catch { setArchiveStatus("failed"); }
 };
 const handleStudentSaved = (studentId: string, values: StudentFormValues) => {
  // Registration already committed: do not insert another student when an external step fails.
  pageWork.clear();
  if(scanPage?.total===1)void work?.file("registration",null).catch(()=>undefined);
  setRegisteredId(studentId);
  if(scanPage)setExistingPages(old=>({...old,[scanPage.page]:studentId}));
  setSubmitted(values);
  setIntakeError("");
  void archiveStudentPdf(studentId);
 };
 const sendGuardianInvitation = async () => {
  if (!registeredId || !school?.id || !submitted || inviteStatus==="sending" || inviteStatus==="sent" || inviteStatus==="failed" || archiveStatus!=="archived") return;
  if (!validPaperGuardianInvite(submitted.guardianEmail, emailConfirmation, emailApproved)) {
   setIntakeError(locale==="ar" ? "يجب تأكيد البريد الإلكتروني والموافقة قبل إرسال الدعوة." : "Confirm the email and approve sending before inviting.");
   return;
  }
  setIntakeError(""); setInviteStatus("sending");
  const relation: GuardianRelationshipType = submitted.guardianRelation === "father" || submitted.guardianRelation === "mother" ? submitted.guardianRelation : submitted.guardianRelation === "other" ? "other" : "relative";
  try {
   await inviteGuardian({
    schoolId:school.id, studentId:registeredId, email:submitted.guardianEmail, fullName:submitted.guardianName,
    phone:submitted.guardianPhone, relationshipType:relation, isPrimary:true, idempotencyKey:invitationKey.current,
   });
   setInviteStatus("sent");
  } catch(error) {
   setInviteStatus("failed");
   setIntakeError(error instanceof GuardianInviteError ? guardianInviteErrorMessage(error.code) : (locale==="ar" ? "تعذر إرسال الدعوة؛ الطالب محفوظ ويمكن معالجة الدعوة لاحقًا." : "Invitation could not be sent; the student remains registered."));
  }
 };
 const logo = getInstitutionLogoUrl(school?.logo_path);
 const ui = locale==="ar" ? {
  review:"مراجعة التسجيل", archive:"أرشفة الاستمارة", done:"تم تسجيل التلميذ", link:"فتح ملف التلميذ",
  archived:"حُفظت الاستمارة داخل وثائق التلميذ الخاصة.", archiving:"جارٍ أرشفة الوثيقة...",
  archiveFailed:"تعذرت أرشفة الاستمارة. التلميذ مسجل بالفعل، فلا تعِد تسجيله.", retry:"إعادة محاولة الأرشفة",
  invite:"إرسال دعوة ولي الأمر", email:"البريد المحدد في الاستمارة", confirm:"أعد كتابة البريد للتأكيد",
  agree:"تحققت من البريد، وأوافق على إرسال دعوة التفعيل إلى هذا العنوان.", send:"إرسال الدعوة", sending:"جارٍ الإرسال...",
  sent:"أُرسلت الدعوة بنجاح.", failed:"تعذر إرسال الدعوة. راجع العنوان أو الصلاحيات.",
  missing:"لم يُدخل بريد لولي الأمر. يمكن إرسال الدعوة لاحقًا من إدارة الأولياء.",
  independent:"فشل الأرشفة أو البريد لا يلغي تسجيل الطالب ولا ينشئ تلميذًا آخر.",
  oneStudent:"أؤكد أن الصفحة المحددة تخص تلميذًا واحدًا، وأنني راجعت معلوماته وصورته.",
 } : {
  review:"Review registration", archive:"PDF archive",done:"Student registered",link:"Open student record",
  archived:"The paper form was saved in this student's private documents.",archiving:"Archiving the PDF...",
  archiveFailed:"PDF archiving failed. Student is already registered; do not create another record.",retry:"Retry archiving",
  invite:"Invite the guardian",email:"Email written on the form",confirm:"Re-enter the email to confirm",
  agree:"I have verified the address and approve sending an activation invitation.",send:"Send invitation",sending:"Sending...",
  sent:"Invitation successfully sent.",failed:"The invitation failed. Review the address or permissions.",
  missing:"No guardian email entered. An invitation may be sent later from guardian management.",
  independent:"An archive or delivery failure does not undo registration or create a duplicate student.",
  oneStudent:"I confirm that the selected page belongs to one student and I reviewed their details and photo.",
 };
 return <main dir={direction} className="smart-paper-view min-h-screen bg-slate-100 px-3 py-5 text-slate-900 sm:px-5">
  <style>{`
    .smart-sheet { box-sizing:border-box; width:196mm; min-height:281mm; margin:0 auto; padding:5mm; color:#173b2d; background:white; font:11px/1.4 Cairo,sans-serif; border:1px solid #dce7df; }
    .smart-sheet * {box-sizing:border-box}
    .smart-sheet h2 {font-size:13px;font-weight:800;border-bottom:1px solid #0b4738;margin:0 0 2mm;padding-bottom:1mm}
    .smart-section {border:1px solid #aabbb0;border-radius:2mm;padding:2.5mm;margin-top:2mm;break-inside:avoid}
    .smart-fields {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:2mm 4mm}
    .smart-field {min-width:0}
    .smart-field strong {display:block;font-weight:600}
    .smart-writing {height:7mm;border-bottom:1px solid #64748b}
    .smart-wide {grid-column:1/-1}
    .smart-photo {width:35mm;height:45mm;flex:none;border:1.5px solid #173b2d;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:2mm}
    @media print {
      @page {size:A4 portrait;margin:7mm}
      html,body,#root {margin:0!important;padding:0!important;background:white!important}
      body * {visibility:hidden!important}
      .smart-paper-view,.smart-paper-view * {visibility:visible!important}
      .smart-paper-view {position:absolute!important;inset:0 auto auto 0!important;width:100%!important;padding:0!important;margin:0!important;background:white!important}
      .smart-no-print {display:none!important}
      .smart-sheet {width:196mm!important;min-height:0!important;margin:0!important;box-shadow:none!important;border:none!important}
    }
  `}</style>
  <div className="smart-no-print mx-auto mb-5 max-w-[1280px] space-y-4">
   <div className="flex flex-wrap items-center justify-between gap-2"><h1 className="text-xl font-extrabold text-[#0B4738] sm:text-2xl">{copy.title}</h1><Button variant="outline" onClick={() => setLocation("/students")} className="gap-2"><ArrowLeft size={16}/>{copy.back}</Button></div>
   <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm leading-6 text-amber-950">{copy.pending}</p>
   <section className="rounded-xl border bg-white p-4 space-y-3">
    <h2 className="flex items-center gap-2 font-bold"><ScanLine size={19}/>{copy.intake}</h2>
    <label className="block text-sm font-semibold">{copy.select}<input ref={input} disabled={saving || scanLoading || (!registeredId&&singleStudentConfirmed) || Boolean(registeredId&&archiveStatus!=="archived") || inviteStatus==="sending"} type="file" accept=".pdf,application/pdf,image/jpeg,image/png,.webp,image/webp" className="mt-2 block w-full min-w-0 rounded-lg border p-2" onChange={event => void selectFile(event.target.files?.[0] ?? null)}/></label>
    <p className="text-xs text-slate-600">{copy.local}</p>
    {scanLoading && <p role="status" className="text-sm text-slate-700">{locale==="ar"?"جارٍ تجهيز الصفحة على جهازك...":"Preparing page locally..."}</p>}
    {error && <p role="alert" className="text-sm text-red-700">{copy.invalid}</p>}
    {file && url && <div className="flex flex-wrap items-center gap-2"><span className="break-all text-sm">{sourceName}</span><a className="rounded-lg border px-3 py-2 text-sm font-bold text-[#0B4738]" href={url} target="_blank" rel="noopener noreferrer">{copy.open}</a><Button disabled={saving || scanLoading || singleStudentConfirmed || Boolean(registeredId&&archiveStatus!=="archived")} variant="outline" onClick={() => { void selectFile(null); if (input.current) input.current.value = ""; }}>{copy.clear}</Button></div>}
    <Button disabled={saving||Boolean(registeredId)} variant="outline" onClick={() => setLocation("/students/new")}>{copy.manual}</Button>
    {intakeError && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{intakeError} {possibleDuplicateId && <a className="font-bold underline" href={"/students/" + possibleDuplicateId}>{ui.link}</a>}</p>}
   </section>
   {scanPage && <section className="rounded-xl border bg-white p-3 space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
     <h2 className="font-bold">{locale==="ar"?"صفحات الدفعة":"Batch pages"} · {scanPage.page}/{scanPage.total}</h2>
     <span className="text-xs">{locale==="ar"?"الصفحات المؤرشفة":"Archived pages"}: {Object.keys(finishedPages).length}</span>
    </div>
    <div className="flex flex-wrap items-center gap-2">
     <select aria-label={locale==="ar"?"اختيار الصفحة":"Select page"} value={scanPage.page} disabled={saving||scanLoading||(!registeredId&&singleStudentConfirmed)||Boolean(registeredId&&archiveStatus!=="archived")||inviteStatus==="sending"} onChange={e=>void renderBatchPage(Number(e.target.value),0)} className="rounded-md border p-2 text-sm">
      {Array.from({length:scanPage.total},(_,index)=>index+1).map(n=><option key={n} value={n}>{n} {finishedPages[n]?"✓":existingPages[n]?"…":""}</option>)}
     </select>
     <Button variant="outline" disabled={saving||scanLoading||singleStudentConfirmed||Boolean(registeredId)} onClick={()=>void renderBatchPage(scanPage.page,(turns+1)%4)}>{locale==="ar"?"تدوير الصفحة":"Rotate page"}</Button>
     {(scanPage.blank||registeredId&&archiveStatus==="archived")&&scanPage.page<scanPage.total&&<Button disabled={saving||inviteStatus==="sending"||scanLoading} onClick={()=>void renderBatchPage(scanPage.page+1,0)}>{locale==="ar"?"متابعة الصفحة التالية":"Review next page"}</Button>}
    </div>
    {existingPages[scanPage.page]&&!registeredId&&<p className="rounded-lg bg-amber-50 p-2 text-sm">{locale==="ar"?"هذه الصفحة مرتبطة بتلميذ مسجل سابقًا. افحص سجله قبل إعادة الاعتماد.":"This page is linked to a previously registered student. Inspect the record before approving again."} <a className="underline font-semibold" href={"/students/"+existingPages[scanPage.page]}>{ui.link}</a></p>}
    {scanPage.blank&&<div role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">{locale==="ar"?"الصفحة تبدو فارغة. لا يمكن تسجيلها؛ انتقل إلى صفحة أخرى.":"This page appears blank and cannot be registered. Select another page."}</div>}
    <p className="text-xs text-slate-600">{locale==="ar"?"تُفصل الصفحات قبل الأرشفة؛ لا تُرفق بيانات تلاميذ آخرين بملف التلميذ. إعادة اختيار الملف نفسه تحافظ على مفتاح التسجيل.":"Pages are isolated before archiving; other students' pages are never attached. Re-selecting the same file preserves registration keys."}</p>
   </section>}
   {scanPage&&!scanPage.blank&&!registeredId&&<Suspense fallback={<p role="status">{locale==="ar"?"جارٍ تجهيز أدوات القراءة...":"Loading scan tools..."}</p>}><PaperScanReview key={scanPage.digest+":"+turns} page={scanPage} locked={singleStudentConfirmed||saving} values={reviewedFields} onFields={setReviewedFields} onPhoto={setReviewedPhoto} onBusy={setReading}/></Suspense>}
   {!registeredId && file && !scanPage?.blank && <section className="rounded-xl border bg-white p-4 space-y-3" aria-label={ui.review}>
    <h2 className="font-black text-lg text-[#0B4738]">{ui.review}</h2>
    <label className="flex items-start gap-2 text-sm font-semibold"><input type="checkbox" className="mt-1" checked={singleStudentConfirmed} disabled={reading||saving||scanLoading} onChange={e=>setSingleStudentConfirmed(e.target.checked)}/>{ui.oneStudent}</label>
    {singleStudentConfirmed && <button type="button" disabled={saving} className="text-sm text-amber-700 underline" onClick={()=>setSingleStudentConfirmed(false)}>{locale==="ar"?"العودة لتصحيح القراءة":"Return to correct the reading"}</button>}
    {singleStudentConfirmed && <div className="grid min-w-0 items-start gap-4 lg:grid-cols-2">
      <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-50 lg:sticky lg:top-4">
       <p className="border-b px-3 py-2 text-sm font-semibold">{locale === "ar" ? "الاستمارة الأصلية للمقارنة أثناء الإدخال" : "Original form for side-by-side review"}</p>
       {url && <iframe title={locale === "ar" ? "معاينة استمارة PDF" : "PDF form preview"} src={url}
        sandbox="" referrerPolicy="no-referrer" className="h-[360px] w-full sm:h-[520px] lg:h-[680px]"/>}
       <p className="p-2 text-xs text-slate-600">{locale === "ar" ? "إن لم يظهر الملف في المعاينة المضمنة، افتحه من زر المعاينة بالأعلى. لا تُرسل البيانات إلى أي خدمة OCR خارجية." : "If the embedded viewer is unavailable, open the PDF using the button above. No data is sent to external OCR."}</p>
      </div>
      <div className="min-w-0"><AddStudentForm key={scanPage?.digest} embedded paperDraftId={scanPage?.digest} initialPaperValues={enrollmentValues(reviewedFields)} initialPaperPhoto={reviewedPhoto} onSavingChange={setSaving} beforeCreate={beforeCreate} createStudent={createPaperStudent} onSaved={handleStudentSaved} /></div>
     </div>}
   </section>}
   {registeredId && <section className="rounded-xl border border-emerald-200 bg-white p-4 space-y-3" aria-label={ui.done}>
    <h2 className="text-xl font-black text-emerald-800">{ui.done}</h2>
    <a href={"/students/" + registeredId} className="inline-block rounded-lg border px-3 py-2 text-sm font-bold text-[#0B4738]">{ui.link}</a>
    <p className="text-sm font-semibold">{ui.archive}: {archiveStatus==="archived" ? ui.archived : archiveStatus==="uploading" ? ui.archiving : ui.archiveFailed}</p>
    {archiveStatus==="failed" && <Button variant="outline" onClick={()=>void archiveStudentPdf(registeredId)}>{ui.retry}</Button>}
    <p className="text-xs text-amber-800">{ui.independent}</p>
    {submitted && <div className="space-y-3 border-t pt-3">
     <h3 className="font-bold">{ui.invite}</h3>
     {submitted.guardianEmail.trim() ? <><p className="break-all text-sm">{ui.email}: <b dir="ltr">{submitted.guardianEmail}</b></p>
      {inviteStatus==="sent" ? <p role="status" className="text-sm text-emerald-800">{ui.sent}</p> : <>
       <label className="block text-sm font-semibold">{ui.confirm}<input type="email" dir="ltr" autoComplete="off" value={emailConfirmation} onChange={e=>setEmailConfirmation(e.target.value)} className="mt-1 block w-full rounded-lg border p-2"/></label>
       <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={emailApproved} onChange={e=>setEmailApproved(e.target.checked)} />{ui.agree}</label>
       <Button disabled={archiveStatus!=="archived" || inviteStatus==="sending" || inviteStatus==="failed" || !validPaperGuardianInvite(submitted.guardianEmail,emailConfirmation,emailApproved)} onClick={()=>void sendGuardianInvitation()}>{inviteStatus==="sending"?ui.sending:ui.send}</Button>
       {inviteStatus==="failed"&&<p role="status" className="text-sm text-red-700">{ui.failed} <a className="font-semibold underline" href="/guardians">{locale === "ar" ? "افتح إدارة الأولياء لمعالجة الدعوة أو إعادة إرسالها." : "Open Guardian Management to resolve or resend the invitation."}</a></p>}
      </>}
     </> : <p className="text-sm text-amber-700">{ui.missing}</p>}
    </div>}
   </section>}
   <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="flex items-center gap-2 font-bold"><FileText size={18}/>{copy.preview}</h2><Button className="gap-2 bg-[#0B4738] text-white" onClick={() => window.print()}><Printer size={18}/>{copy.print}</Button></div>
  </div>
  <div className="mx-auto max-w-full overflow-x-auto print:overflow-visible">
  <article className="smart-sheet" aria-label={copy.paper} data-template-version={SMART_PAPER_VERSION}>
   <header className="flex items-start justify-between gap-3 border-b-2 border-[#0B4738] pb-2">
    {logo && <img src={logo} alt="" className="size-12 shrink-0 object-contain"/>}
    <div className="min-w-0 flex-1"><strong>{copy.school}: {school?.name}</strong><h1 className="text-lg font-black">{copy.paper}</h1><p>{copy.instructions}</p></div>
    <div className="w-[32mm] shrink-0"><p>{copy.formCode}: <b dir="ltr">{SMART_PAPER_VERSION}</b></p><Field id="form_id" label={copy.formId}/></div>
   </header>
   <section className="smart-section"><h2>{copy.student}</h2>
    <div className="flex items-start gap-4"><div className="smart-fields min-w-0 flex-1">
     <Field id="first_name" label={copy.first}/><Field id="last_name" label={copy.last}/><Field id="birth_date" label={copy.birth}/>
     <div data-paper-field="gender" className="smart-field"><strong>{copy.gender}</strong><div className="flex gap-3 pt-2"><span>□ {copy.male}</span><span>□ {copy.female}</span></div></div>
     <Field id="education_level" label={copy.education}/><Field id="education_year" label={copy.year}/><Field id="previous_school" label={copy.previous} wide/>
    </div><div className="smart-photo" data-paper-field="student_photo"><strong>{copy.photo}</strong><span>{copy.photoHint}</span></div></div>
   </section>
   <section className="smart-section"><h2>{copy.guardian}</h2><div className="smart-fields">
    <Field id="guardian_name" label={copy.name}/><Field id="guardian_relation" label={copy.relation}/><Field id="guardian_phone" label={copy.phone}/><Field id="guardian_job" label={copy.job}/>
    <div className="smart-wide" dir="ltr"><Field id="guardian_email" label={copy.email}/><p className="text-[9px]">{copy.emailHint}</p></div>
   </div></section>
   <section className="smart-section"><h2>{copy.office}</h2><div className="smart-fields"><Field id="branch" label={copy.branch}/><Field id="class" label={copy.cohort}/><Field id="start_date" label={copy.start}/></div></section>
   <section className="smart-section"><p>{copy.declaration}</p><div className="smart-fields mt-2"><Field id="guardian_signature" label={copy.signature}/><Field id="signed_date" label={copy.date}/></div></section>
   <footer className="mt-3 border-t pt-2 text-[9px]">{copy.privacy}</footer>
  </article>
  </div>
 </main>;
}
