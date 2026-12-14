import { studyMode } from "@/lib/class-study-modes";
import { useWorkState } from "@/contexts/WebWork";
import {useAcademicLifecycleAvailability} from "@/hooks/useAcademicLifecycleAvailability";
import {changedSubstituteAttendanceRows,validSubstitutePortion,type DraftRow} from "@/lib/substitution-drafts";
import {useEffect,useRef,useState} from "react";
import {CalendarClock,ClipboardCheck,RefreshCw,ShieldCheck,UserRoundCheck} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Card} from "@/components/ui/card";
import {Input} from "@/components/ui/input";
import {useAuth} from "@/contexts/AuthContext";
import {useLocale} from "@/contexts/LocaleContext";
import {fetchBranches} from "@/lib/students";
import {QURAN_SURAHS} from "@/lib/memorization";
import {getSubstitutionWorkspace,issueAcademicSubstitution,revokeAcademicSubstitution,listMySubstitutions,getMySubstitutionRoster,saveSubstituteAttendance,saveSubstituteQuran,operationForPayload,getSubstitutionErrorMessage,type SubstitutionWorkspace,type MySubstitution,type SubstituteRoster,type SubstituteQuranRecord} from "@/lib/academic-substitution";

type Tr=(ar:string,en:string)=>string;
const selectClass="h-10 w-full rounded-lg border bg-background px-2 text-sm";
const labelClass="block space-y-1 text-sm font-medium";
const today=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"Africa/Algiers",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const time=(value:string,locale:string)=>new Intl.DateTimeFormat(locale==="ar"?"ar-DZ-u-nu-latn":"en-GB",{timeZone:"Africa/Algiers",hour:"2-digit",minute:"2-digit"}).format(new Date(value));
function Manager({schoolId,branchId,date,tr,locale}:{schoolId:string;branchId:string;date:string;tr:Tr;locale:"ar"|"en"}){
 const [data,setData]=useState<SubstitutionWorkspace|null>(null),[absence,setAbsence]=useState(""),[recipient,setRecipient]=useState(""),[allowA,setAllowA]=useState(true),[allowM,setAllowM]=useState(true),[reason,setReason]=useState(""),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[reload,setReload]=useState(0);
 const [revoking,setRevoking]=useState(""),[cancelReason,setCancelReason]=useState("");
 useEffect(()=>{let live=true;setData(null);setAbsence("");setRecipient("");setConfirmed(false);getSubstitutionWorkspace(schoolId,branchId,date).then(x=>{if(live)setData(x);}).catch(e=>{if(live)setMessage(getSubstitutionErrorMessage(e,locale));});return()=>{live=false;};},[schoolId,branchId,date,reload,locale]);
 const selected=data?.absences.find(x=>x.id+":"+x.classId===absence);
 const issue=async()=>{if(busy||!selected||!recipient||!reason.trim()||!confirmed||(!allowA&&!allowM))return;setBusy(true);setMessage("");try{
  await issueAcademicSubstitution({schoolId,branchId,classId:selected.classId,sessionDate:date,absenceRecordId:selected.id,substituteProfileId:recipient,allowAttendance:allowA,allowMemorization:allowM,reason});
  setReason("");setConfirmed(false);setMessage(tr("تم اعتماد التكليف.","Assignment approved."));setReload(n=>n+1);
 }catch(e){setMessage(getSubstitutionErrorMessage(e,locale));}finally{setBusy(false);}};
 const revoke=async()=>{if(busy||!revoking||!cancelReason.trim())return;setBusy(true);try{if(!await revokeAcademicSubstitution(revoking,cancelReason))throw Error("SUBSTITUTION_INVALID_RESPONSE");setRevoking("");setCancelReason("");setMessage(tr("أُلغي التكليف.","Assignment revoked."));setReload(n=>n+1);}catch(e){setMessage(getSubstitutionErrorMessage(e,locale));}finally{setBusy(false);}};
 return <Card className="space-y-4 p-4">
  <div className="flex items-center justify-between gap-2"><h2 className="flex items-center gap-2 font-bold"><ShieldCheck size={20}/>{tr("اعتماد الاستخلاف","Approve substitution")}</h2><Button variant="outline" size="sm" disabled={busy} onClick={()=>setReload(n=>n+1)}><RefreshCw size={16}/>{tr("تحديث","Refresh")}</Button></div>
  <p className="text-sm text-muted-foreground">{tr("يشترط غياب مثبت ليوم أو حصة محددة، وحلقة ذات توقيت مضبوط. لا يمنح التكليف صلاحية دائمة.","A documented day or session absence and a valid class schedule are required. Assignment grants no permanent access.")}</p>
  {data&&<><div className="grid gap-3 sm:grid-cols-2">
   <label className={labelClass}>{tr("المعلم الغائب والحلقة","Absent teacher and class")}<select className={selectClass} disabled={busy} value={absence} onChange={e=>{setAbsence(e.target.value);setConfirmed(false);}}><option value="">{tr("اختر الغياب المثبت","Select confirmed absence")}</option>{data.absences.map(x=><option key={x.id+":"+x.classId} value={x.id+":"+x.classId}>{x.teacherName} — {x.className} ({x.absenceKind==="session"?tr("غياب حصة","Session absence"):tr("غياب يوم","Day absence")})</option>)}</select></label>
   <label className={labelClass}>{tr("المستخلف","Substitute")}<select className={selectClass} value={recipient} disabled={busy} onChange={e=>{setRecipient(e.target.value);setConfirmed(false);}}><option value="">{tr("اختر الشخص","Select person")}</option>{Array.from(new Map(data.candidates.map(x=>[x.profileId,x])).values()).map(x=><option key={x.profileId} value={x.profileId}>{x.name}</option>)}</select></label>
  </div>
  <div className="flex flex-wrap gap-4 text-sm"><label className="flex items-center gap-2"><input type="checkbox" checked={allowA} disabled={busy} onChange={e=>{setAllowA(e.target.checked);setConfirmed(false);}}/>{tr("الحضور","Attendance")}</label><label className="flex items-center gap-2"><input type="checkbox" checked={allowM} disabled={busy} onChange={e=>{setAllowM(e.target.checked);setConfirmed(false);}}/>{tr("الحفظ والمراجعة","Memorization and revision")}</label></div>
  <label className={labelClass}>{tr("سبب التكليف","Assignment reason")}<Input value={reason} maxLength={500} disabled={busy} onChange={e=>{setReason(e.target.value);setConfirmed(false);}}/></label>
  {selected?.startsAt&&selected?.endsAt&&<p className="text-sm">{date} · {time(selected.startsAt,locale)}–{time(selected.endsAt,locale)} · {tr("بتوقيت الجزائر","Algiers time")}</p>}
  <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/>{tr("راجعت الغياب والحلقة والمستخلف والصلاحيات.","I reviewed the absence, class, substitute and permissions.")}</label>
  <Button disabled={busy||!selected||!recipient||!reason.trim()||!confirmed||(!allowA&&!allowM)||!navigator.onLine} onClick={()=>void issue()}>{tr("اعتماد التكليف","Approve assignment")}</Button>
  <div className="space-y-2 border-t pt-3"><h3 className="font-semibold">{tr("تكليفات التاريخ المحدد","Assignments for selected date")}</h3>{data.assignments.length===0&&<p className="text-sm text-muted-foreground">{tr("لا توجد تكليفات.","No assignments.")}</p>}
  {data.assignments.map(x=><div key={x.id} className="space-y-2 rounded-lg border p-3 text-sm"><div className="font-semibold">{x.className} — {x.substituteName}</div><div>{x.teacherName} · {time(x.startsAt,locale)}–{time(x.endsAt,locale)}</div><div>{({scheduled:tr("مجدول","Scheduled"),active:tr("نشط","Active"),expired:tr("منتهٍ","Expired"),revoked:tr("ملغى","Revoked"),invalidated:tr("غير صالح","Invalidated")} as Record<string,string>)[x.status]??x.status}</div><div className="break-words text-muted-foreground">{x.reason}</div>
   {x.status!=="revoked"&&x.status!=="expired"&&<Button variant="outline" size="sm" disabled={busy} onClick={()=>{setRevoking(x.id);setCancelReason("");}}>{tr("إلغاء التكليف","Revoke assignment")}</Button>}
   {revoking===x.id&&<div className="space-y-2"><Input value={cancelReason} maxLength={500} disabled={busy} placeholder={tr("سبب الإلغاء","Revocation reason")} onChange={e=>setCancelReason(e.target.value)}/><div className="flex gap-2"><Button variant="destructive" disabled={busy||!cancelReason.trim()||!navigator.onLine} onClick={()=>void revoke()}>{tr("تأكيد الإلغاء","Confirm revocation")}</Button><Button variant="outline" disabled={busy} onClick={()=>setRevoking("")}>{tr("رجوع","Back")}</Button></div></div>}
  </div>)}</div></>}
  {message&&<p role="status" className="text-sm">{message}</p>}
 </Card>;
}

function Session({grant,tr,locale}:{grant:MySubstitution;tr:Tr;locale:"ar"|"en"}){
 const [roster,setRoster]=useState<SubstituteRoster|null>(null),[drafts,setDrafts]=useState<Record<string,DraftRow>>({}),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[reload,setReload]=useState(0);
 const [q,setQ]=useState<SubstituteQuranRecord>({studentId:"",kind:"new_memorization",surah:1,start:1,end:1,rating:4,errors:0,result:"memorized",notes:"",next:""});
 const attOp=useRef<{payload:string;id:string}|null>(null),qOp=useRef<{payload:string;id:string}|null>(null),running=useRef(false);
 useEffect(()=>{let live=true;setRoster(null);setDrafts({});getMySubstitutionRoster(grant.id).then(r=>{if(!live)return;setRoster(r);setDrafts(Object.fromEntries(r.students.map(s=>[s.id,{status:s.attendance?.status??"",note:s.attendance?.note??"",arrivalTime:s.attendance?.arrivalTime??""}])));setQ(x=>({...x,studentId:r.students.some(s=>s.id===x.studentId)?x.studentId:r.students[0]?.id??""}));}).catch(e=>{if(live)setMessage(getSubstitutionErrorMessage(e,locale));});return()=>{live=false;};},[grant.id,reload,locale]);
 const patch=(id:string,value:Partial<DraftRow>)=>setDrafts(x=>({...x,[id]:{...x[id],...value}}));
 const rows=roster?changedSubstituteAttendanceRows(roster.students,drafts):[];
 const validPortion=validSubstitutePortion(q.start,q.end,QURAN_SURAHS[q.surah-1]?.ayahCount??0);
 const attend=async()=>{if(!grant.active||running.current||!roster?.allowAttendance||!navigator.onLine||!rows.length)return;
 running.current=true;setBusy(true);setMessage("");try{attOp.current=operationForPayload(attOp.current,rows);await saveSubstituteAttendance(roster,attOp.current.id,rows);attOp.current=null;setMessage(tr("تم حفظ الحضور.","Attendance saved."));setReload(n=>n+1);}catch(e){setMessage(getSubstitutionErrorMessage(e,locale));}finally{running.current=false;setBusy(false);}};
 const saveQ=async()=>{if(!grant.active||running.current||!roster?.allowMemorization||!q.studentId||!navigator.onLine||!validPortion||!Number.isInteger(q.errors)||q.errors<0||q.errors>100)return;running.current=true;setBusy(true);setMessage("");try{qOp.current=operationForPayload(qOp.current,q);await saveSubstituteQuran(grant.id,qOp.current.id,q);setMessage(tr("تم حفظ السجل القرآني.","Quran record saved."));}catch(e){setMessage(getSubstitutionErrorMessage(e,locale));}finally{running.current=false;setBusy(false);}};
 const grouped=studyMode(roster?.studyModes,q.kind)==="group";
 const personal=useRef<Record<string,SubstituteQuranRecord>>({});
 const ranges=useRef<Record<string,Pick<SubstituteQuranRecord,"surah"|"start"|"end">>>({});
 const changeEvaluation=(studentId:string,kind:SubstituteQuranRecord["kind"])=>{
   if(!roster?.studyModes){
    setQ(x=>({...x,kind,studentId,result:kind===x.kind?x.result:kind==="near_revision"||kind==="distant_revision"?"revised":"memorized"}));
    return;
   }
   personal.current[q.studentId+":"+q.kind]=q;
   if(grouped)ranges.current[q.kind]={surah:q.surah,start:q.start,end:q.end};
   const existing=personal.current[studentId+":"+kind];
   const shared=studyMode(roster.studyModes,kind)==="group"?ranges.current[kind]:undefined;
   const next:SubstituteQuranRecord=existing??{studentId,kind,surah:1,start:1,end:1,rating:4,errors:0,notes:"",next:"",
      result:kind==="near_revision"||kind==="distant_revision"?"revised":"memorized"};
   setQ({...next,...shared});setMessage("");
 };
 const revision=q.kind==="near_revision"||q.kind==="distant_revision";
 return <Card className="space-y-4 p-4"><h3 className="font-bold">{grant.className} — {grant.sessionDate}</h3>
 <p className="text-sm text-muted-foreground">{tr("هذه صلاحية مؤقتة وتحتاج اتصالًا بالإنترنت. لا يتم تخزين سجلات الاستخلاف في الطابور المحلي.","Temporary access requires connectivity. Substitute records are not stored in the local offline queue.")}</p>
 {!grant.active&&<p role="alert" className="text-sm text-amber-800">{tr("انتهت صلاحية هذه الحصة. احتفظنا بالمدخلات غير المحفوظة هنا للمراجعة؛ لن تُرسل تلقائيًا. لا تغادر الصفحة قبل مراجعتها.","Access to this session has ended. Unsaved entries remain here for review and will not be sent automatically. Review them before leaving this page.")}</p>}
 {roster?.allowAttendance&&<div className="space-y-2"><h4 className="font-semibold">{tr("حضور التلاميذ","Student attendance")}</h4>
 {roster.students.map(s=><div key={s.id} className="grid gap-2 rounded-lg border p-2 sm:grid-cols-[1fr_9rem_1fr]"><span className="self-center text-sm font-medium">{s.name}</span><select className={selectClass} disabled={busy} value={drafts[s.id]?.status??""} onChange={e=>patch(s.id,{status:e.target.value as DraftRow["status"]})}><option value="">{tr("اختر الحالة","Select status")}</option><option value="present">{tr("حاضر","Present")}</option><option value="absent">{tr("غائب","Absent")}</option><option value="late">{tr("متأخر","Late")}</option><option value="excused_absence">{tr("غياب مبرر","Excused absence")}</option></select><Input disabled={busy} maxLength={500} placeholder={tr("ملاحظة","Note")} value={drafts[s.id]?.note??""} onChange={e=>patch(s.id,{note:e.target.value})}/>{drafts[s.id]?.status==="late"&&<Input type="time" disabled={busy} aria-label={tr("وقت الوصول","Arrival time")} value={drafts[s.id]?.arrivalTime??""} onChange={e=>patch(s.id,{arrivalTime:e.target.value})}/>}</div>)}
 <Button disabled={!grant.active||busy||!navigator.onLine||!rows.length} onClick={()=>void attend()}>{tr("حفظ الحضور","Save attendance")}</Button></div>}
 {roster?.allowMemorization&&<div className="space-y-3 border-t pt-3"><h4 className="font-semibold">{tr("تسجيل الحفظ والمراجعة","Record memorization and revision")}</h4><div className="grid gap-3 sm:grid-cols-2">
 <label className={labelClass}>{tr("نوع الجلسة","Session type")}<select className={selectClass} disabled={busy} value={q.kind} onChange={e=>changeEvaluation(q.studentId,e.target.value as SubstituteQuranRecord["kind"])}><option value="new_hifz">{tr("حفظ الجديد","New learning")}</option><option value="new_memorization">{tr("تسميع الجديد","New recitation")}</option><option value="near_revision">{tr("المراجعة القريبة","Recent revision")}</option><option value="distant_revision">{tr("المراجعة البعيدة","Older revision")}</option><option value="assessment">{tr("التقييم","Assessment")}</option></select></label>
 {roster.studyModes&&<p className="self-center text-sm font-medium">{grouped?tr("جماعي · يبقى المقطع عند تغيير التلميذ","Group · passage retained across students"):tr("فردي · مقطع مستقل لكل تلميذ","Individual · one passage per student")}</p>}
 {!grouped&&<label className={labelClass}>{tr("التلميذ","Student")}<select className={selectClass} disabled={busy} value={q.studentId} onChange={e=>changeEvaluation(e.target.value,q.kind)}>{roster.students.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
 <label className={labelClass}>{tr("السورة","Surah")}<select className={selectClass} disabled={busy} value={q.surah} onChange={e=>setQ(x=>({...x,surah:Number(e.target.value),start:1,end:1}))}>{QURAN_SURAHS.map((s,i)=><option key={i+1} value={i+1}>{i+1}. {s.name}</option>)}</select></label>
 <label className={labelClass}>{tr("من الآية","From ayah")}<Input type="number" min={1} max={QURAN_SURAHS[q.surah-1]?.ayahCount} disabled={busy} value={q.start} onChange={e=>setQ(x=>({...x,start:Number(e.target.value)}))}/></label>
 <label className={labelClass}>{tr("إلى الآية","To ayah")}<Input type="number" min={q.start} max={QURAN_SURAHS[q.surah-1]?.ayahCount} disabled={busy} value={q.end} onChange={e=>setQ(x=>({...x,end:Number(e.target.value)}))}/></label>
 {grouped&&<label className={labelClass}>{tr("التلميذ","Student")}<select className={selectClass} disabled={busy} value={q.studentId} onChange={e=>changeEvaluation(e.target.value,q.kind)}>{roster.students.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
 <label className={labelClass}>{tr("التقييم","Assessment")}<select className={selectClass} disabled={busy} value={q.rating} onChange={e=>setQ(x=>({...x,rating:Number(e.target.value)}))}><option value={5}>{tr("ممتاز","Excellent")}</option><option value={4}>{tr("جيد","Good")}</option><option value={2}>{tr("متوسط","Average")}</option><option value={1}>{tr("يعيد","Repeat")}</option></select></label>
 <label className={labelClass}>{tr("النتيجة","Result")}<select className={selectClass} disabled={busy} value={q.result} onChange={e=>setQ(x=>({...x,result:e.target.value as SubstituteQuranRecord["result"]}))}>{revision?<><option value="revised">{tr("راجع","Revised")}</option><option value="not_revised">{tr("لم يراجع","Not revised")}</option></>:<><option value="memorized">{tr("استظهر","Recited")}</option><option value="not_memorized">{tr("لم يستظهر","Not recited")}</option></>}</select></label>
 <label className={labelClass}>{tr("عدد الأخطاء","Errors")}<Input type="number" min={0} max={100} disabled={busy} value={q.errors} onChange={e=>setQ(x=>({...x,errors:Number(e.target.value)}))}/></label>
 <label className={labelClass}>{tr("ملاحظات المعلم","Teacher notes")}<Input maxLength={1000} disabled={busy} value={q.notes} onChange={e=>setQ(x=>({...x,notes:e.target.value}))}/></label><label className={labelClass}>{tr("الواجب القادم","Next assignment")}<Input maxLength={1000} disabled={busy} value={q.next} onChange={e=>setQ(x=>({...x,next:e.target.value}))}/></label></div>
 <Button disabled={!grant.active||busy||!navigator.onLine||!q.studentId||!validPortion||!Number.isInteger(q.errors)||q.errors<0||q.errors>100} onClick={()=>void saveQ()}>{tr("حفظ السجل","Save record")}</Button></div>}
 {message&&<p role="status" className="text-sm">{message}</p>}
 </Card>;
}
function AcademicSubstitutionsWorkspace(){
 const {school,user,isSchoolAdmin,activeRoleCodes}=useAuth();const {locale,direction}=useLocale();const tr:Tr=(a,b)=>locale==="ar"?a:b;
 const manager=isSchoolAdmin||activeRoleCodes.includes("branch_manager");
 const [branches,setBranches]=useState<{id:string;name:string}[]>([]),[branch,setBranch]=useWorkState("branch", ""),[date,setDate]=useWorkState("date", today),[grants,setGrants]=useState<MySubstitution[]>([]),[grantId,setGrantId]=useState(""),[error,setError]=useState(""),[reload,setReload]=useState(0);
 useEffect(()=>{let live=true;if(!school?.id||!manager)return;fetchBranches(school.id).then(x=>{if(live){setBranches(x);setBranch(x[0]?.id??"");}}).catch(e=>{if(live)setError(getSubstitutionErrorMessage(e,locale));});return()=>{live=false;};},[school?.id,manager,locale]);
 useEffect(()=>{let live=true;let running=false;const load=async()=>{if(!school?.id||running)return;running=true;try{const x=await listMySubstitutions(school.id);if(live){setGrants(old=>[...x,...old.filter(g=>g.id===grantId&&!x.some(n=>n.id===g.id)).map(g=>({...g,active:false}))]);setError("");}}catch(e){if(live){setGrants(old=>old.filter(g=>g.id===grantId).map(g=>({...g,active:false})));setError(getSubstitutionErrorMessage(e,locale));}}finally{running=false;}};void load();const timer=window.setInterval(()=>void load(),15000);window.addEventListener("focus",load);return()=>{live=false;window.clearInterval(timer);window.removeEventListener("focus",load);};},[school?.id,user?.id,reload,locale,grantId]);
 const current=grants.find(g=>g.id===grantId);
 return <main dir={direction} className="mx-auto max-w-5xl space-y-4 p-4"><header className="rounded-2xl border bg-card p-5"><h1 className="flex items-center gap-2 text-xl font-bold"><CalendarClock size={24}/>{tr("استخلاف المعلمين","Teacher substitutions")}</h1><p className="mt-2 text-sm text-muted-foreground">{tr("تكليف محدد بالحصة، مع حفظ هوية المعلم الأصلي والمستخلف.","Session-scoped assignments preserve both the original teacher and substitute identity.")}</p></header>
 {manager&&school?.id&&<><Card className="grid gap-3 p-4 sm:grid-cols-2"><label className={labelClass}>{tr("الفرع","Branch")}<select className={selectClass} value={branch} onChange={e=>setBranch(e.target.value)}>{branches.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label><label className={labelClass}>{tr("تاريخ الحصة","Session date")}<Input type="date" value={date} onChange={e=>setDate(e.target.value)}/></label></Card>{branch&&date&&<Manager key={school.id+":"+branch+":"+date} schoolId={school.id} branchId={branch} date={date} tr={tr} locale={locale}/>}</>}
 <Card className="space-y-3 p-4"><div className="flex items-center justify-between"><h2 className="flex items-center gap-2 font-bold"><UserRoundCheck size={19}/>{tr("حصص الاستخلاف المسندة إليّ","My assigned substitute sessions")}</h2><Button variant="outline" size="sm" onClick={()=>setReload(n=>n+1)}><RefreshCw size={16}/>{tr("تحديث","Refresh")}</Button></div>
 {grants.length===0&&<p className="text-sm text-muted-foreground">{tr("لا توجد حصص استخلاف حالية.","No current substitute sessions.")}</p>}
 {grants.map(g=><div key={g.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3"><div className="text-sm"><div className="font-semibold">{g.className} — {g.sessionDate}</div><div>{time(g.startsAt,locale)}–{time(g.endsAt,locale)} · {g.active?tr("نشط","Active"):tr("غير نشط","Inactive")}</div></div><Button variant="outline" disabled={!g.active} onClick={()=>setGrantId(g.id)}><ClipboardCheck size={17}/>{tr("فتح الحصة","Open session")}</Button></div>)}
 {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}</Card>
 {current&&<Session key={current.id} grant={current} tr={tr} locale={locale}/>}
 </main>;
}

export default function AcademicSubstitutions(){
 const available=useAcademicLifecycleAvailability();
 const {locale}=useLocale();
 return available?<AcademicSubstitutionsWorkspace/>:<p role="status" className="p-6">{locale==="ar"?"الاستخلاف غير متاح حاليًا. أعد المحاولة بعد قليل.":"Substitution is currently unavailable. Please try again shortly."}</p>;
}
