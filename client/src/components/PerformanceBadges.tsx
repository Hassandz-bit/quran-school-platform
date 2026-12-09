import ExcellenceCertificatePreview from "@/components/ExcellenceCertificatePreview";
import { useEffect, useState } from "react";
import { Award, BookOpen, CalendarDays, Medal, Repeat, ShieldCheck, Trophy, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { QURAN_SURAHS } from "@/lib/memorization";
import { getSupabaseClient } from "@/lib/supabase";
import { printExcellenceCertificate, type Certificate } from "@/lib/excellence-certificate";
import { useAuth } from "@/contexts/AuthContext";

export type PerformanceAward={id:string;studentName:string;schoolName:string;className:string;scope?:string;kind:string;period:string;startsOn:string;endsOn:string;surah:number;rank:number;score:number;certificate:boolean;issuedAt:string};
type Candidate={studentId:string;name:string;className?:string;score:number|null;observed:number;expected:number;rank:number|null};
const domains=[
 {id:"attendance",ar:"شارة المواظبة",en:"Attendance badge",icon:CalendarDays,color:"bg-sky-50 text-sky-900"},
 {id:"conduct",ar:"شارة حسن السلوك",en:"Conduct badge",icon:ShieldCheck,color:"bg-amber-50 text-amber-900"},
 {id:"hifz",ar:"شارة نجم الحفظ",en:"Memorization badge",icon:BookOpen,color:"bg-emerald-50 text-emerald-900"},
 {id:"revision",ar:"شارة إتقان المراجعة",en:"Revision badge",icon:Repeat,color:"bg-indigo-50 text-indigo-900"},
 {id:"recitation",ar:"شارة إجادة التسميع",en:"Recitation badge",icon:Award,color:"bg-violet-50 text-violet-900"},
] as const;
const periods=[["day","اليوم","Day"],["week","الأسبوع","Week"],["month","الشهر","Month"],["surah","السورة","Surah"],["hizb","الحزب","Hizb"],["juz","الجزء","Juz"],["custom","فترة مخصصة","Custom period"]] as const;
const dateToday=()=>new Intl.DateTimeFormat("sv-SE",{timeZone:"Africa/Algiers",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
function periodLabel(period:string,ar:boolean){return periods.find(p=>p[0]===period)?.[ar?1:2]??period;}
function awardTitle(award:PerformanceAward,ar:boolean){
 const domain=domains.find(d=>d.id===award.kind);
 return (domain?(ar?domain.ar:domain.en):award.kind)+" — "+periodLabel(award.period,ar)+(award.surah?" "+(award.period==="surah"?(QURAN_SURAHS.find(s=>s.number===award.surah)?.name??award.surah):award.surah):"")+" — "+award.startsOn+(award.startsOn!==award.endsOn?" / "+award.endsOn:"");
}
function awardCertificate(a:PerformanceAward,ar:boolean):Certificate{
 return {id:a.id,className:a.className,studentName:a.studentName,schoolName:a.schoolName,raceTitle:awardTitle(a,ar),kind:a.kind,award:"winner",rank:a.rank,issuedAt:a.issuedAt};
}
export function PerformanceAwardCard({award,ar}:{award:PerformanceAward;ar:boolean}){
 const domain=domains.find(d=>d.id===award.kind);
 const Icon=domain?.icon??Medal;
 const [printError,setPrintError]=useState(false);
 const metal=award.rank===1?"bg-gradient-to-br from-amber-200 via-yellow-50 to-amber-400 border-amber-500":award.rank===2?"bg-gradient-to-br from-slate-200 via-white to-slate-400 border-slate-400":"bg-gradient-to-br from-orange-200 via-orange-50 to-orange-400 border-orange-500";
 return <Card className="space-y-3 p-4">
  <div className="flex items-center gap-3"><div className={"grid size-16 shrink-0 place-items-center rounded-full border-2 text-slate-900 shadow-sm "+metal}><Icon size={27}/><span className="-mt-2 text-xs font-bold">#{award.rank}</span></div><div className="min-w-0"><p className="font-bold break-words">{award.studentName}</p><p className="text-sm text-muted-foreground">{award.className}</p><p className="text-sm font-semibold">{ar?domain?.ar:domain?.en}</p></div></div>
  <div className="rounded-xl border bg-muted/30 p-3 text-sm"><p>{awardTitle(award,ar)}</p><p className="mt-1 font-bold">{award.score}%</p></div>
  {award.certificate&&<details className="space-y-2"><summary className="cursor-pointer text-sm font-semibold">{ar?"معاينة الشهادة":"Certificate preview"}</summary><ExcellenceCertificatePreview certificate={awardCertificate(award,ar)} ar={ar}/><Button size="sm" variant="outline" onClick={()=>setPrintError(!printExcellenceCertificate(awardCertificate(award,ar),ar))}><Printer size={15}/>{ar?"طباعة أو حفظ PDF" :"Print or save PDF"}</Button></details>}
  {printError&&<p role="alert" className="text-sm text-destructive">{ar?"اسمح بالنوافذ المنبثقة للطباعة.":"Allow pop-ups for printing."}</p>}
 </Card>;
}
export default function PerformanceBadges({schoolId,classes,categories,canSchool,ar}:{schoolId:string;classes:{id:string;name:string}[];categories:{id:string;name:string}[];canSchool:boolean;ar:boolean}){
 const tr=(a:string,b:string)=>ar?a:b;
 const {activeRoleCodes}=useAuth();
 const [classId,setClassId]=useState("");
 const [scope,setScope]=useState("class");const [categoryId,setCategoryId]=useState("");
 const [kind,setKind]=useState("attendance");
 const [period,setPeriod]=useState("day");
 const [start,setStart]=useState(dateToday);
 const [end,setEnd]=useState(dateToday);
 const [surah,setSurah]=useState("1");
 const [rows,setRows]=useState<Candidate[]|null>(null);
 const [history,setHistory]=useState<PerformanceAward[]>([]);
 const [historyError,setHistoryError]=useState(false);
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState("");
 const [error,setError]=useState("");
 const [cert,setCert]=useState(true);
 const [confirm,setConfirm]=useState(false);
 const [student,setStudent]=useState("");
 const [rating,setRating]=useState("5");
 const [note,setNote]=useState("");
 const [revision,setRevision]=useState(0);
 const [historyKind,setHistoryKind]=useState("all");const [historyPeriod,setHistoryPeriod]=useState("all");
 const selectedClass=classId||classes[0]?.id||"";
 const scopeTarget=scope==="school"?schoolId:scope==="category"?(categoryId||categories[0]?.id||""):selectedClass;
 const quranPeriod=["surah","hizb","juz"].includes(period);
 const quranKind=["hifz","revision","recitation"].includes(kind);
 const field="w-full rounded-xl border bg-background p-2.5 text-sm";
 useEffect(()=>{let active=true;setHistoryError(false);void(async()=>{try{const {data,error}=await getSupabaseClient().rpc("get_performance_badge_history",{target_school_id:schoolId});if(error||!Array.isArray(data))throw error??new Error("invalid");if(active)setHistory(data as PerformanceAward[]);}catch{if(active)setHistoryError(true);}})();return()=>{active=false;};},[schoolId,revision]);
 useEffect(()=>{setRows(null);setConfirm(false);setError("");setMessage("");setStudent("");},[schoolId,scope,scopeTarget,kind,period,start,end,surah]);
 const args={target_school_id:schoolId,target_class_id:scopeTarget,target_scope:scope,target_kind:kind,target_period:period,target_start:start,target_end:period==="day"?start:end,target_surah:quranPeriod?Number(surah):0};
 const valid=!!scopeTarget&&(scope==="class"||!quranKind||quranPeriod)&&!!start&&!!args.target_end&&start<=args.target_end&&args.target_end<=dateToday()&&(!quranPeriod||quranKind);
 const preview=async()=>{if(!valid||busy)return;setBusy(true);setRows(null);setConfirm(false);setError("");setMessage("");try{const {data,error}=await getSupabaseClient().rpc("preview_excellence_badges",args);if(error||!Array.isArray(data))throw error??new Error("invalid");setRows(data as Candidate[]);}catch{setError(tr("تعذر احتساب الشارات. تحقق من الفترة والصلاحيات.","Unable to calculate badges. Check period and permissions."));}finally{setBusy(false);}};
 const approve=async()=>{if(!valid||busy||!confirm||!rows?.some(r=>r.rank!==null&&r.rank<=3))return;setBusy(true);setError("");try{const {data,error}=await getSupabaseClient().rpc("approve_excellence_badges",{...args,target_certificate:cert});if(error||!data)throw error??new Error("invalid");setConfirm(false);setRows(null);setMessage(data.alreadyApproved?tr("هذه الدورة معتمدة سابقًا.","This cycle was already approved."):tr("الشارات الممنوحة: ","Badges issued: ")+data.awards+" · "+tr("إشعارات الأولياء: ","Guardian notifications: ")+data.notifications);setRevision(n=>n+1);}catch{setError(tr("تعذر اعتماد الشارات.","Unable to approve badges."));}finally{setBusy(false);}};
 const saveConduct=async()=>{if(!student||!note.trim()||busy||!selectedClass||period!=="day"||scope!=="class")return;setBusy(true);setError("");try{const {error}=await getSupabaseClient().rpc("save_excellence_conduct",{target_school_id:schoolId,target_class_id:selectedClass,target_student_id:student,target_date:start,target_rating:Number(rating),target_evidence:note.trim()});if(error)throw error;setStudent("");setNote("");setConfirm(false);const refreshed=await getSupabaseClient().rpc("preview_excellence_badges",args);setRows(!refreshed.error&&Array.isArray(refreshed.data)?refreshed.data as Candidate[]:null);setMessage(tr("تم حفظ تقييم السلوك. أعد احتساب الشارات.","Conduct saved. Recalculate badges."));}catch{setError(tr("تعذر حفظ تقييم السلوك.","Unable to save conduct assessment."));}finally{setBusy(false);}};
 return <div className="space-y-5">
  <div className="rounded-3xl bg-gradient-to-l from-[#0b4e3d] to-[#244665] p-5 text-white"><Medal className="mb-3 text-amber-200" size={34}/><h2 className="text-xl font-bold">{tr("شارات الأداء المستمرة","Continuous performance badges")}</h2><p className="mt-2 text-sm leading-6">{tr("تكريم مستند إلى سجلات المعلم، مستقل عن المسابقات. تصل التهنئة إلى الولي تلقائيًا بعد اعتماد الشارة.","Recognition from teacher records, independent of competitions. Guardians are notified automatically upon approval.")}</p></div>
  <Card className="space-y-4 p-4">
   <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{domains.map(d=><button disabled={busy} type="button" key={d.id} aria-pressed={kind===d.id} className={"rounded-2xl p-4 text-sm font-semibold "+d.color+(kind===d.id?" ring-2 ring-emerald-700":"")} onClick={()=>{setKind(d.id);if(!["hifz","revision","recitation"].includes(d.id)&&quranPeriod)setPeriod("day");}}><d.icon className="mx-auto mb-2" size={25}/>{tr(d.ar,d.en)}</button>)}</div>
   {canSchool&&<label className="block text-sm">{tr("نطاق التكريم","Award scope")}<select className={field} disabled={busy} value={scope} onChange={e=>setScope(e.target.value)}><option value="class">{tr("الحلقة","Class")}</option><option value="category">{tr("فئة الحلقات","Class category")}</option><option value="school">{tr("المدرسة","School")}</option></select></label>}
   {scope==="category"&&<select className={field} disabled={busy} value={scopeTarget} onChange={e=>setCategoryId(e.target.value)}>{categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select>}
   {scope==="class"&&<label className="block text-sm">{tr("الحلقة","Class")}<select disabled={busy} className={field} value={selectedClass} onChange={e=>setClassId(e.target.value)}>{classes.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
   <div className="flex flex-wrap gap-2">{periods.filter(p=>!["surah","hizb","juz"].includes(p[0])||quranKind).map(([id,a,b])=><Button key={id} disabled={busy} size="sm" variant={period===id?"default":"outline"} onClick={()=>{setPeriod(id);setSurah("1");}}>{tr(a,b)}</Button>)}</div>
   <div className="grid grid-cols-2 gap-3"><label className="text-sm">{tr("من","From")}<Input disabled={busy} type="date" max={dateToday()} value={start} onChange={e=>setStart(e.target.value)}/></label>{period!=="day"&&<label className="text-sm">{tr("إلى","To")}<Input disabled={busy} type="date" min={start} max={dateToday()} value={end} onChange={e=>setEnd(e.target.value)}/></label>}</div>
   {period==="week"&&<p className="text-xs text-muted-foreground">{tr("اختر سبعة أيام متتالية.","Select seven consecutive days.")}</p>}
   {period==="month"&&<p className="text-xs text-muted-foreground">{tr("اختر شهرًا تقويميًا كاملًا.","Select one full calendar month.")}</p>}
   {quranPeriod&&<select disabled={busy} className={field} value={surah} onChange={e=>setSurah(e.target.value)}>{period==="surah"?QURAN_SURAHS.map(s=><option value={s.number} key={s.number}>{s.name}</option>):Array.from({length:period==="hizb"?60:30},(_,i)=><option value={i+1} key={i+1}>{i+1}</option>)}</select>}
   {scope!=="class"&&quranKind&&!quranPeriod&&<p className="text-sm text-muted-foreground">{tr("للمقارنة بين الحلقات اختر سورة أو حزبًا أو جزءًا موحدًا.","For cross-class comparison, choose a common surah, hizb or juz.")}</p>}
   <p className="text-xs text-muted-foreground">{tr("يشترط اكتمال التقييمات وبلوغ 60% على الأقل، ويحصل المتعادلون على المركز نفسه. لا يُمنح ترتيب لسجل ناقص.","Complete evidence and at least 60% are required. Equal scores share the same rank. Incomplete records are not ranked.")}</p>
   <Button disabled={!valid||busy} onClick={()=>void preview()}>{tr("احتساب المراكز","Calculate ranks")}</Button>
   {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}{message&&<p role="status" className="text-sm text-emerald-700">{message}</p>}
  </Card>
  {rows&&<Card className="space-y-3 p-4"><h3 className="flex items-center gap-2 font-bold"><Trophy size={20}/>{tr("معاينة الاستحقاق","Eligibility preview")}</h3>
   {rows.length===0&&<p className="text-sm">{tr("لا يوجد مشاركون مؤهلون.","No eligible participants.")}</p>}
   {rows.map(r=><div key={r.studentId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3"><div><p className="font-semibold">{r.name}</p>{scope!=="class"&&<p className="text-xs">{r.className}</p>}<p className="text-xs text-muted-foreground">{r.observed}/{r.expected} · {r.score===null?"—":r.score+"%"}</p></div><span className={"rounded-full px-3 py-1 text-xs font-bold "+(r.rank===1?"bg-amber-100 text-amber-900":r.rank===2?"bg-slate-100 text-slate-900":r.rank===3?"bg-orange-100 text-orange-900":"bg-muted")}>{r.rank!==null&&r.rank<=3?"#"+r.rank:tr("غير متوج","Not awarded")}</span>{scope==="class"&&kind==="conduct"&&period==="day"&&activeRoleCodes.includes("teacher")&&<Button size="sm" variant="outline" disabled={busy} onClick={()=>{setStudent(r.studentId);setRating("5");setNote("");}}>{tr("تقييم السلوك","Assess conduct")}</Button>}</div>)}
   {student&&kind==="conduct"&&period==="day"&&<div className="space-y-2 rounded-xl border p-3"><p className="font-semibold">{rows.find(r=>r.studentId===student)?.name}</p><select className={field} disabled={busy} value={rating} onChange={e=>setRating(e.target.value)}>{[["5","ممتاز","Excellent"],["4","جيد","Good"],["2","متوسط","Average"],["1","يعيد","Needs improvement"]].map(([id,a,b])=><option key={id} value={id}>{tr(a,b)}</option>)}</select><textarea disabled={busy} className={field} maxLength={500} value={note} onChange={e=>setNote(e.target.value)} placeholder={tr("ملاحظة تربوية موثقة","Documented conduct note")}/><Button disabled={busy||!note.trim()} onClick={()=>void saveConduct()}>{tr("حفظ تقييم السلوك","Save conduct assessment")}</Button></div>}
   <label className="flex gap-2 text-sm"><input type="checkbox" checked={cert} disabled={busy} onChange={e=>setCert(e.target.checked)}/>{tr("إرفاق شهادة للمتوجين","Issue certificates to winners")}</label>
   <label className="flex gap-2 text-sm"><input type="checkbox" checked={confirm} disabled={busy} onChange={e=>setConfirm(e.target.checked)}/>{tr("راجعت السجلات وانتهت حصص الفترة. أعتمد الشارات وإشعار الأولياء.","I reviewed the records and the period's sessions have ended. Approve badges and notify guardians.")}</label>
   <Button disabled={busy||!confirm||!rows.some(r=>r.rank!==null&&r.rank<=3)} onClick={()=>void approve()}>{tr("اعتماد الشارات وإرسالها للأولياء","Approve badges and notify guardians")}</Button>
  </Card>}
  <h3 className="font-bold">{tr("سجل شارات الأداء","Performance badge archive")}</h3>
  <div className="grid grid-cols-2 gap-2"><select className={field} aria-label={tr("نوع الشارة","Badge type")} value={historyKind} onChange={e=>setHistoryKind(e.target.value)}><option value="all">{tr("كل الأنواع","All types")}</option>{domains.map(d=><option key={d.id} value={d.id}>{tr(d.ar,d.en)}</option>)}</select><select className={field} aria-label={tr("الفترة","Period")} value={historyPeriod} onChange={e=>setHistoryPeriod(e.target.value)}><option value="all">{tr("الكل","All")}</option>{periods.map(p=><option key={p[0]} value={p[0]}>{tr(p[1],p[2])}</option>)}</select></div>
  {historyError?<p role="alert" className="text-sm">{tr("تعذر تحميل الشارات.","Unable to load badges.")}</p>:history.length===0?<Card className="p-4 text-sm">{tr("لم تُكتسب شارات بعد.","No earned badges yet.")}</Card>:<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{history.filter(a=>(historyKind==="all"||a.kind===historyKind)&&(historyPeriod==="all"||a.period===historyPeriod)).map(a=><PerformanceAwardCard key={a.id} award={a} ar={ar}/>)}</div>}
 </div>;
}
