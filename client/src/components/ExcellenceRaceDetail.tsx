import { printExcellenceCertificate, printExcellenceCertificates, headings, type Certificate } from "@/lib/excellence-certificate";
import { useCallback,useEffect,useState } from "react";
import { Award, ArrowLeft, Medal, Printer, Trophy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getSupabaseClient } from "@/lib/supabase";
type Race={id:string;title:string;status:string;startsOn:string;endsOn:string;kind:string};
type Participant={id:string;name:string;className:string;quality:number|null;completion:number|null;evidence:string|null;score:number|null;rank:number|null};

type Detail={goal:string;status:string;canManage:boolean;participants:Participant[];certificates:Certificate[]};

export default function ExcellenceRaceDetail({schoolId,race,ar,onBack,onChanged}:{schoolId:string;race:Race;ar:boolean;onBack:()=>void;onChanged:()=>void}){
 const tr=(a:string,b:string)=>ar?a:b;
 const [detail,setDetail]=useState<Detail|null>(null);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [selected,setSelected]=useState<Participant|null>(null);
 const [quality,setQuality]=useState("");const [completion,setCompletion]=useState("");const [evidence,setEvidence]=useState("");
 const [suggestion,setSuggestion]=useState<string>("");
 const [certificate,setCertificate]=useState<Certificate|null>(null);
 const [confirm,setConfirm]=useState<"launch"|"finalize"|"cancel"|null>(null);
 const [cancelReason,setCancelReason]=useState("");const [notice,setNotice]=useState("");
 const load=useCallback(async()=>{
  setError("");
  try{
   const {data,error}=await getSupabaseClient().rpc("get_excellence_race_detail",{target_school_id:schoolId,target_race_id:race.id});
   if(error||!data||!Array.isArray(data.participants)||!Array.isArray(data.certificates))throw error??new Error("invalid");
   setDetail(data as Detail);
  }catch{setDetail(null);setError(ar?"تعذر تحميل تفاصيل السباق.":"Unable to load competition details.");}
 },[schoolId,race.id,ar]);
 useEffect(()=>{void load();},[load]);
 const mutation=async(action:"launch"|"score"|"finalize"|"cancel")=>{
  if(busy||(action==="cancel"&&!cancelReason.trim()))return;
  if(action==="score"&&(!selected||!quality.trim()||!completion.trim()||!evidence.trim()||!Number.isInteger(Number(quality))||!Number.isInteger(Number(completion))||Number(quality)<0||Number(quality)>100||Number(completion)<0||Number(completion)>100))return;
  setBusy(true);setError("");
  try{
   const args={target_school_id:schoolId,target_race_id:race.id};
   const {error}=action==="score"?await getSupabaseClient().rpc("score_excellence_participant",{...args,target_student_id:selected!.id,target_quality:Number(quality),target_completion:Number(completion),target_evidence:evidence.trim()}):action==="cancel"?await getSupabaseClient().rpc("cancel_excellence_race",{...args,target_reason:cancelReason.trim()}):await getSupabaseClient().rpc(action==="launch"?"launch_excellence_race":"finalize_excellence_race",args);
   if(error)throw error;
   setSelected(null);setConfirm(null);await load();onChanged();
  }catch(e){
   const code=typeof e==="object"&&e!==null&&"message"in e?String(e.message):"";
   setError(code==="EXCELLENCE_INCOMPLETE_SCORES"?tr("يجب تقييم كل المشاركين قبل الاعتماد.","All participants must be judged before approval."):code==="EXCELLENCE_NO_PARTICIPANTS"?tr("لا يوجد مشاركون مؤهلون.","No eligible participants."):tr("تعذر تنفيذ العملية. تحقق من التوقيت والصلاحيات والاشتراك.","Operation failed. Check dates, permissions and subscription."));
  }finally{setBusy(false);}
 };
 const suggest=async()=>{
  if(!selected||busy)return;
  setBusy(true);setError("");setSuggestion("");
  try{
   const {data,error}=await getSupabaseClient().rpc(race.kind==="attendance"?"suggest_excellence_attendance_score":"suggest_excellence_quran_score",{target_school_id:schoolId,target_race_id:race.id,target_student_id:selected.id});
   if(error||!data)throw error??new Error("no evidence");
   const summary=race.kind==="attendance"?tr("الحصص المسجلة: ","Recorded sessions: ")+data.observed+"/"+data.total+" — "+tr("الحضور: ","Attendance: ")+data.achieved+" — "+tr("الغياب المبرر: ","Excused absences: ")+data.excused:tr("الآيات المقيمة: ","Observed verses: ")+data.observed+"/"+data.total+" — "+tr("الآيات المحققة: ","Achieved: ")+data.achieved;
   setSuggestion(summary);
   if(data.quality!==null&&data.completion!==null){setQuality(String(data.quality));setCompletion(String(data.completion));setEvidence(("Academic record suggestion: "+summary+"; source IDs: "+(data.sourceIds as string[]).join(", ")).slice(0,1000));}
   else setSuggestion(summary+" — "+tr("السجلات غير مكتملة، لم تُستبدل الدرجات.","Incomplete evidence; scores were not replaced."));
  }catch{setError(tr("تعذر جلب اقتراح التقييم من السجلات.","Unable to retrieve academic evidence."));}finally{setBusy(false);}
 };
 const notify=async()=>{
  if(!certificate||busy)return;
  setBusy(true);setError("");setNotice("");
  try{const {data,error}=await getSupabaseClient().rpc("notify_excellence_certificate",{target_school_id:schoolId,target_certificate_id:certificate.id});if(error)throw error;setNotice(Number(data)>0?tr("تم إنشاء إشعار للولي المرتبط.","Notification created for linked guardian."):tr("لم تُنشأ إشعارات جديدة: ربما أُرسلت سابقًا أو لا يوجد ولي مرتبط.","No new notifications: already sent or no linked guardian."));}catch{setError(tr("تعذر إنشاء إشعار الولي.","Unable to create guardian notification."));}finally{setBusy(false);}
 };
 const scored=detail?.participants.filter(p=>p.quality!==null).length??0;
 const leaders=detail?.status==="completed"?detail.participants.filter(p=>p.rank!==null&&p.rank<=3):[];
 const printAll=()=>{if(detail?.certificates.length&&!printExcellenceCertificates(detail.certificates,ar))setError(tr("اسمح بالنوافذ المنبثقة للطباعة.","Allow pop-ups for printing."));};
 const printCertificate=()=>{if(certificate&&!printExcellenceCertificate(certificate,ar))setError(tr("اسمح بالنوافذ المنبثقة للطباعة.","Allow pop-ups for printing."));};
 return <div className="space-y-4">
  <Button variant="outline" onClick={onBack}><ArrowLeft size={16}/>{tr("عودة للمسابقات","Back to races")}</Button>
  <Card className="space-y-3 p-4"><div className="flex items-center gap-3"><Trophy className="text-amber-600"/><h2 className="text-xl font-bold">{race.title}</h2></div><p className="text-sm text-muted-foreground">{detail?.goal}</p><p className="text-xs">{race.startsOn} — {race.endsOn}</p>
   {detail?.canManage&&detail.status==="draft"&&<Button disabled={busy} onClick={()=>setConfirm("launch")}>{tr("إطلاق السباق وتثبيت المشاركين","Launch and freeze participants")}</Button>}
   {detail&&["scheduled","active"].includes(detail.status)&&<><p className="text-sm">{tr("التقييمات المكتملة","Judged")}: {scored} / {detail.participants.length}</p><div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full bg-emerald-600" style={{width:(detail.participants.length?100*scored/detail.participants.length:0)+"%"}}/></div><p className="text-xs text-muted-foreground">{tr("تحكيم يدوي موثق: جودة الأداء 60% وتحقيق الهدف 40%. لا يُعدّ تقييمًا آليًا من سجلات الحفظ.","Supervised rubric: quality 60%, target completion 40%. Not automatic academic-record scoring.")}</p>{detail.canManage&&<Button disabled={busy||!detail.participants.length||scored!==detail.participants.length||race.status!=="review"} onClick={()=>setConfirm("finalize")}>{tr("اعتماد النتائج وإنشاء الشهادات","Approve results and issue certificates")}</Button>}</>}
   {detail?.canManage&&["draft","scheduled","active"].includes(detail.status)&&<Button variant="outline" className="text-red-700" disabled={busy} onClick={()=>{setCancelReason("");setConfirm("cancel");}}>{tr("إلغاء السباق","Cancel race")}</Button>}
  </Card>
  {error&&<p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
  {!detail&&!error&&<p role="status">{tr("جارٍ التحميل…","Loading…")}</p>}
  {!!leaders.length&&<Card className="space-y-3 p-4"><h3 className="flex items-center gap-2 font-bold"><Trophy className="text-amber-600"/>{tr("لوحة المتصدرين","Leaderboard")}</h3><div className="grid gap-3 sm:grid-cols-3">{leaders.map(p=><div key={p.id} className={`rounded-2xl border p-4 text-center ${p.rank===1?"border-amber-300 bg-amber-50 text-amber-950":p.rank===2?"border-slate-300 bg-slate-50 text-slate-900":"border-orange-200 bg-orange-50 text-orange-950"}`}><Medal size={32} className="mx-auto mb-2"/><p className="text-xs font-medium">{tr("المركز ","Rank ")}{p.rank}</p><p className="mt-1 break-words font-bold">{p.name}</p><p className="text-xs">{p.className}</p><p className="mt-2 text-2xl font-bold">{p.score}%</p></div>)}</div></Card>}
  {!!detail?.participants.length&&<Card className="space-y-2 p-4"><h3 className="font-bold">{tr("المشاركون والنتائج","Participants and results")}</h3>{detail.participants.map(p=><div key={p.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-3 last:border-0"><div><div className="font-medium">{p.rank!==null&&<span className="me-2 text-amber-700">#{p.rank}</span>}{p.name}</div><p className="text-xs text-muted-foreground">{p.className}</p></div>{["completed","cancelled"].includes(detail.status)?<span className="font-semibold">{p.score===null?"—":p.score+"%"}</span>:<Button size="sm" variant="outline" disabled={busy||!["active","review"].includes(race.status)} onClick={()=>{setSelected(p);setSuggestion("");setQuality(p.quality===null?"":String(p.quality));setCompletion(p.completion===null?"":String(p.completion));setEvidence(p.evidence??"");}}>{p.quality===null?tr("تقييم","Judge"):tr("مراجعة التقييم","Review score")}</Button>}</div>)}</Card>}
  {!!detail?.certificates.length&&<Card className="space-y-3 p-4"><h3 className="flex items-center gap-2 font-bold"><Award className="text-amber-600"/>{tr("الشهادات الصادرة","Issued certificates")}</h3><Button variant="outline" size="sm" onClick={printAll}><Printer size={16}/>{tr("طباعة كل الشهادات","Print all certificates")}</Button>{detail.certificates.map(c=><div key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3"><span><Medal className="me-2 inline text-amber-600" size={18}/>{c.studentName} — {c.award==="winner"?"#"+c.rank:tr("مشاركة","Participation")}</span><Button variant="outline" size="sm" onClick={()=>{setNotice("");setError("");setCertificate(c);}}>{tr("معاينة وطباعة","Preview and print")}</Button></div>)}</Card>}
  <Dialog open={!!selected} onOpenChange={o=>{if(!o&&!busy)setSelected(null);}}><DialogContent><DialogHeader><DialogTitle>{selected?.name}</DialogTitle></DialogHeader><div className="space-y-3">{["hifz","revision","recitation","surah","attendance"].includes(race.kind)&&<><Button variant="outline" disabled={busy} onClick={()=>void suggest()}>{race.kind==="attendance"?tr("اقتراح التقييم من سجلات الحضور","Suggest from attendance records"):tr("اقتراح التقييم من سجلات الحفظ","Suggest from Quran records")}</Button>{suggestion&&<p role="status" className="text-sm text-muted-foreground">{suggestion}</p>}</>}<label className="block text-sm">{tr("جودة الأداء / 100","Quality / 100")}<Input type="number" min={0} max={100} step={1} value={quality} onChange={e=>setQuality(e.target.value)}/></label><label className="block text-sm">{tr("تحقيق الهدف / 100","Goal completion / 100")}<Input type="number" min={0} max={100} step={1} value={completion} onChange={e=>setCompletion(e.target.value)}/></label><label className="block text-sm">{tr("دليل التقييم (إلزامي)","Judging evidence (required)")}<textarea className="mt-1 w-full rounded-lg border bg-background p-2" rows={3} maxLength={1000} value={evidence} onChange={e=>setEvidence(e.target.value)}/></label>{error&&<p role="alert" className="text-sm text-red-700">{error}</p>}<Button disabled={busy||!quality||!completion||!evidence.trim()} onClick={()=>void mutation("score")}>{tr("حفظ التقييم","Save score")}</Button></div></DialogContent></Dialog>
  <Dialog open={!!confirm} onOpenChange={o=>{if(!o&&!busy)setConfirm(null);}}><DialogContent><DialogHeader><DialogTitle>{tr("تأكيد العملية","Confirm action")}</DialogTitle></DialogHeader><p className="text-sm">{confirm==="launch"?tr("ستثبت قائمة المشاركين ومعايير المسابقة.","The participant roster and rules will be frozen."):confirm==="cancel"?tr("سيُلغى السباق مع الاحتفاظ بتاريخه.","The race will be cancelled without deleting its history."):tr("سيُعتمد الترتيب النهائي وتصدر الشهادات تلقائيًا؛ لا يمكن تعديل الدرجات بعد ذلك.","Final rankings and certificates will be issued; scores cannot be edited afterward.")}</p>{confirm==="cancel"&&<label className="block text-sm">{tr("سبب الإلغاء","Cancellation reason")}<Input value={cancelReason} maxLength={500} onChange={e=>setCancelReason(e.target.value)}/></label>}{error&&<p role="alert" className="text-sm text-red-700">{error}</p>}<Button disabled={busy||(confirm==="cancel"&&!cancelReason.trim())} onClick={()=>confirm&&void mutation(confirm)}>{tr("تأكيد","Confirm")}</Button></DialogContent></Dialog>
  <Dialog open={!!certificate} onOpenChange={o=>{if(!o)setCertificate(null);}}><DialogContent className="max-w-3xl"><DialogHeader><DialogTitle>{tr("معاينة الشهادة","Certificate preview")}</DialogTitle></DialogHeader>{certificate&&<><div className="rounded-xl border-4 border-double border-[#b99a43] bg-[#fffcf0] p-5 text-center text-[#124638]"><Award className="mx-auto mb-2 text-amber-600" size={40}/><p>{certificate.schoolName}</p><h3 className="my-3 text-xl font-bold">{certificate.award==="participation"?tr("شهادة مشاركة","Participation certificate"):headings[certificate.kind]?.[ar?0:1]}</h3><p className="text-lg font-bold">{certificate.studentName}</p><p className="my-2">{certificate.raceTitle}</p><p>{certificate.award==="winner"?tr("المركز ","Rank ")+certificate.rank:tr("تقديرًا لمشاركته","In recognition of participation")}</p><p className="mt-4 break-all text-xs">{certificate.id}</p></div><Button onClick={printCertificate}><Printer size={16}/>{tr("طباعة أو حفظ PDF","Print or save PDF")}</Button>{detail?.canManage&&<Button variant="outline" disabled={busy} onClick={()=>void notify()}>{tr("إشعار ولي الأمر","Notify guardian")}</Button>}{notice&&<p role="status" className="text-sm">{notice}</p>}{error&&<p role="alert" className="text-sm text-red-700">{error}</p>}</>}</DialogContent></Dialog>
 </div>;
}
