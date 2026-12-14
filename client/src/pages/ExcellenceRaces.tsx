import { useWorkState } from "@/contexts/WebWork";
import { useEffect, useState, useCallback } from "react";
import { Award, BookOpen, CalendarDays, Flag, Medal, Plus, RefreshCw, Repeat, ShieldCheck, Star, Target, Trophy } from "lucide-react";
import { QURAN_SURAHS } from "@/lib/memorization";
import PerformanceBadges from "@/components/PerformanceBadges";
import ExcellenceRaceDetail from "@/components/ExcellenceRaceDetail";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/contexts/AuthContext";
import { useLocale } from "@/contexts/LocaleContext";
import { getSupabaseClient } from "@/lib/supabase";

const kinds = [
 {id:"hifz",ar:"حفظ القرآن",en:"Memorization",icon:BookOpen,style:"bg-emerald-50 text-emerald-800"},
 {id:"revision",ar:"إتقان المراجعة",en:"Revision",icon:Repeat,style:"bg-blue-50 text-blue-800"},
 {id:"recitation",ar:"جودة التسميع",en:"Recitation",icon:Award,style:"bg-violet-50 text-violet-800"},
 {id:"attendance",ar:"المواظبة",en:"Attendance",icon:CalendarDays,style:"bg-sky-50 text-sky-800"},
 {id:"conduct",ar:"حسن السلوك",en:"Conduct",icon:ShieldCheck,style:"bg-amber-50 text-amber-800"},
 {id:"surah",ar:"إنجاز سورة",en:"Surah completion",icon:Star,style:"bg-rose-50 text-rose-800"},
] as const;
type Race = {id:string;title:string;kind:string;scope:string;startsOn:string;endsOn:string;status:string;winnerCount:number};
type EarnedBadge={studentId:string;name:string;kind:string;wins:number;bestRank:number};
type Workspace = {races:Race[];classes:{id:string;name:string;categoryId:string|null}[];categories:{id:string;name:string}[];canSchool:boolean;canCreate:boolean};
const empty:Workspace={races:[],classes:[],categories:[],canSchool:false,canCreate:false};
const today=()=>{
 const parts=new Intl.DateTimeFormat("en",{timeZone:"Africa/Algiers",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
 return ["year","month","day"].map(type=>parts.find(part=>part.type===type)?.value??"").join("-");
};
export default function ExcellenceRaces(){
 const {school,user}=useAuth(); const {locale,direction}=useLocale(); const ar=locale==="ar";
 const tr=(a:string,b:string)=>ar?a:b;
 const [workspace,setWorkspace]=useState<Workspace>(empty);
 const [status,setStatus]=useState<"loading"|"ready"|"error">("loading");
 const [tab,setTab]=useWorkState<"races"|"create"|"awards"|"badges">("tab", "races");
 const [badges,setBadges]=useState<EarnedBadge[]>([]);const [badgeStatus,setBadgeStatus]=useState<"loading"|"ready"|"error">("loading");
 const [filter,setFilter]=useWorkState("filter", "all");
 const [scopeFilter,setScopeFilter]=useWorkState("scopeFilter", "all");
 const [kindFilter,setKindFilter]=useWorkState("kindFilter", "all");
 const [search,setSearch]=useWorkState("search", "");
 const [selectedRaceId,setSelectedRaceId]=useWorkState<string|null>("selectedRaceId", null);
 const [title,setTitle]=useWorkState("title", ""); const [kind,setKind]=useWorkState<string>("kind", "hifz");
 const [surah,setSurah]=useWorkState("surah", "1");const [fromAyah,setFromAyah]=useWorkState("fromAyah", "1");const [toAyah,setToAyah]=useWorkState("toAyah", "7");
 const quranTarget=["hifz","revision","recitation","surah"].includes(kind);
 const maxAyah=QURAN_SURAHS.find(item=>item.number===Number(surah))?.ayahCount??0;
 const validRange=!quranTarget||(maxAyah>0&&Number.isInteger(Number(fromAyah))&&Number.isInteger(Number(toAyah))&&Number(fromAyah)>=1&&Number(toAyah)>=Number(fromAyah)&&Number(toAyah)<=maxAyah);
 const [scope,setScope]=useWorkState("scope", "class"); const [target,setTarget]=useWorkState("target", "");
 const [starts,setStarts]=useWorkState("starts", today); const [ends,setEnds]=useWorkState("ends", today);
 const [goal,setGoal]=useWorkState("goal", ""); const [winners,setWinners]=useWorkState("winners", "3");
 const [participation,setParticipation]=useWorkState("participation", false); const [saving,setSaving]=useState(false);
 const [message,setMessage]=useState("");
 const load=useCallback(async()=>{
   if(!school?.id||!user?.id) return;
   setStatus("loading");
   const {data,error}=await getSupabaseClient().rpc("get_excellence_workspace",{target_school_id:school.id});
   if(error||!data||!Array.isArray(data.races)){setWorkspace(empty);setStatus("error");return;}
   setWorkspace(data as Workspace);setStatus("ready");
 },[school?.id,user?.id]);
 useEffect(()=>{void load();},[load]);
 useEffect(()=>{
   if(tab!=="badges"||!school?.id||!user?.id)return;
   let active=true;setBadgeStatus("loading");setBadges([]);
   void (async()=>{try{const {data,error}=await getSupabaseClient().rpc("get_excellence_badges",{target_school_id:school.id});if(error||!Array.isArray(data))throw error??new Error("invalid");if(active){setBadges(data as EarnedBadge[]);setBadgeStatus("ready");}}catch{if(active)setBadgeStatus("error");}})();
   return ()=>{active=false;};
 },[tab,school?.id,user?.id]);
 const submit=async()=>{
  if(!school?.id||saving||status!=="ready"||!workspace.canCreate||!validRange||title.trim().length<2||!goal.trim()||!starts||!ends||starts>ends||(scope!=="school"&&!target))return;
  setSaving(true);setMessage("");
  try {
   const {error}=await getSupabaseClient().rpc("create_excellence_race",{
    target_school_id:school.id,target_title:title.trim(),target_kind:kind,target_scope:scope,
    target_scope_id:scope==="school"?null:target,target_starts_on:starts,target_ends_on:ends,
    target_goal:goal.trim(),target_winner_count:Number(winners),target_participation:participation,target_surah:quranTarget?Number(surah):null,target_ayah_start:quranTarget?(kind==="surah"?1:Number(fromAyah)):null,target_ayah_end:quranTarget?(kind==="surah"?maxAyah:Number(toAyah)):null
   });
   if(error)throw error;
   setTitle("");setGoal("");setTab("races");await load();
  }catch{setMessage(tr("تعذر حفظ السباق. تحقق من البيانات والصلاحيات.","Unable to save the race. Check details and permissions."));}
  finally{setSaving(false);}
 };
 const selectedRace=workspace.races.find(r=>r.id===selectedRaceId);
 const statusLabels:Record<string,[string,string]>={active:["جارية","Active"],scheduled:["قادمة","Upcoming"],completed:["مكتملة","Completed"],review:["بانتظار الاعتماد","Awaiting approval"],cancelled:["ملغاة","Cancelled"],draft:["مسودة","Draft"]};
 const filtered=workspace.races.filter(r=>(filter==="all"||r.status===filter)&&(scopeFilter==="all"||r.scope===scopeFilter)&&(kindFilter==="all"||r.kind===kindFilter)&&r.title.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
 const field="mt-1 w-full rounded-xl border border-slate-200 bg-background p-2.5 text-sm";
 if(selectedRace&&school?.id)return <div dir={direction} className="mx-auto max-w-6xl p-2 sm:p-5"><ExcellenceRaceDetail key={selectedRace.id} schoolId={school.id} race={selectedRace} ar={ar} onBack={()=>setSelectedRaceId(null)} onChanged={()=>void load()}/></div>;
 return <div dir={direction} className="mx-auto max-w-6xl space-y-5 p-2 sm:p-5">
  <section className="relative overflow-hidden rounded-3xl bg-gradient-to-bl from-[#064638] via-[#0b6554] to-[#18394c] p-5 text-white sm:p-8">
   <div className="pointer-events-none absolute end-3 top-3 opacity-10"><Trophy className="size-32 sm:size-48"/></div>
   <div className="relative"><div className="mb-3 inline-flex items-center gap-2 rounded-full border border-white/20 px-3 py-1 text-xs"><Medal size={16}/>{tr("رحلة نحو الإتقان","A journey toward mastery")}</div>
   <h1 className="text-2xl font-bold sm:text-4xl">{tr("سباق المتميزين","Race of excellence")}</h1>
   <p className="mt-2 max-w-xl text-sm leading-7 text-emerald-50">{tr("نتنافس في الخير، ونحتفي بالتقدم والإتقان والمواظبة. مسابقات عادلة لكل حلقة وفئة.","Celebrate progress, mastery and commitment through fair competitions.")}</p>
   {status==="ready"&&workspace.canCreate&&<Button className="mt-4 bg-amber-100 text-emerald-950 hover:bg-amber-200" onClick={()=>setTab("create")}><Plus size={18}/>{tr("إنشاء سباق","Create race")}</Button>}</div>
  </section>
  <div className="flex flex-wrap gap-2">{([["races","المسابقات","Races",Flag],["create","إنشاء سباق","Create",Plus],["badges","شارات التميز","Badges",Medal],["awards","التتويج والشهادات","Awards",Award]] as const).filter(([id])=>id!=="create"||workspace.canCreate).map(([id,a,b,Icon])=><Button key={id} variant={tab===id?"default":"outline"} onClick={()=>setTab(id)}><Icon size={17}/>{tr(a,b)}</Button>)}</div>
  {status==="loading"&&<p role="status" className="text-sm text-muted-foreground">{tr("جارٍ تحميل المسابقات…","Loading races…")}</p>}
  {status==="error"&&<Card className="p-4 text-sm"><p role="alert">{tr("تعذر تحميل بوابة المسابقات. الخدمة غير متاحة أو الصلاحيات غير كافية.","The race service is unavailable or access is denied.")}</p><Button className="mt-3" variant="outline" onClick={()=>void load()}><RefreshCw size={16}/>{tr("إعادة المحاولة","Retry")}</Button></Card>}
  {status==="ready"&&tab==="races"&&<>
   <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{([["active","سباقات جارية","Active",Trophy],["scheduled","سباقات قادمة","Upcoming",CalendarDays],["completed","سباقات مكتملة","Completed",Medal],["draft","مسودات","Drafts",Target]] as const).map(([id,a,b,Icon])=><Card key={id} className="p-4"><Icon className="mb-2 text-emerald-700" size={22}/><div className="text-2xl font-bold">{workspace.races.filter(r=>r.status===id).length}</div><div className="text-xs text-muted-foreground">{tr(a,b)}</div></Card>)}</div>
   <h2 className="text-lg font-bold">{tr("مجالات التميز","Areas of excellence")}</h2>
   <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{kinds.map(k=><div key={k.id} className={"flex items-center gap-3 rounded-2xl p-4 "+k.style}><k.icon size={23}/><span className="font-semibold text-sm">{tr(k.ar,k.en)}</span></div>)}</div>
   <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-bold">{tr("سجل المسابقات","Competitions")}</h2><select aria-label={tr("حالة السباق","Race status")} className="rounded-lg border bg-background p-2" value={filter} onChange={e=>setFilter(e.target.value)}>{[["all","الكل","All"],["active","جارية","Active"],["scheduled","قادمة","Upcoming"],["completed","مكتملة","Completed"],["review","بانتظار الاعتماد","Awaiting approval"],["cancelled","ملغاة","Cancelled"],["draft","مسودة","Draft"]].map(([id,a,b])=><option key={id} value={id}>{tr(a,b)}</option>)}</select></div>
   <div className="flex flex-wrap gap-2">{[["all","الكل","All"],["class","سباقات الحلقة","Class races"],["category","سباقات الفئات","Category races"],["school","سباقات المدرسة","School races"]].map(([id,a,b])=><Button key={id} size="sm" variant={scopeFilter===id?"default":"outline"} aria-pressed={scopeFilter===id} onClick={()=>setScopeFilter(id)}>{tr(a,b)}</Button>)}</div>
   <div className="grid gap-2 sm:grid-cols-2"><Input aria-label={tr("بحث عن سباق","Search races")} placeholder={tr("بحث عن سباق","Search races")} value={search} onChange={e=>setSearch(e.target.value)}/><select aria-label={tr("نوع المسابقة","Competition type")} className="rounded-lg border bg-background p-2 text-sm" value={kindFilter} onChange={e=>setKindFilter(e.target.value)}><option value="all">{tr("كل الأنواع","All types")}</option>{kinds.map(k=><option key={k.id} value={k.id}>{tr(k.ar,k.en)}</option>)}</select></div>
   {filtered.length===0?<Card className="p-8 text-center"><Flag className="mx-auto mb-3 text-emerald-700"/><p>{tr("لا توجد مسابقات في هذا القسم بعد.","No competitions yet.")}</p></Card>:filtered.map(r=><Card key={r.id} className="flex flex-wrap items-center justify-between gap-3 p-4"><div><p className="font-bold">{r.title}</p><p className="text-xs text-muted-foreground">{tr(kinds.find(k=>k.id===r.kind)?.ar??r.kind,kinds.find(k=>k.id===r.kind)?.en??r.kind)} · {r.startsOn} — {r.endsOn}</p></div><span className="rounded-full bg-muted px-3 py-1 text-xs">{statusLabels[r.status]?.[ar?0:1]??r.status}</span><span className="rounded-full bg-emerald-50 px-3 py-1 text-xs text-emerald-800">{tr(r.scope==="class"?"الحلقة":r.scope==="category"?"الفئة":"المدرسة",r.scope)}</span><Button variant="outline" size="sm" onClick={()=>setSelectedRaceId(r.id)}>{tr("فتح السباق","Open race")}</Button></Card>)}
  </>}
  {status==="ready"&&tab==="create"&&workspace.canCreate&&<Card className="space-y-4 p-4 sm:p-6">
   <h2 className="text-lg font-bold">{tr("إعداد سباق جديد","Create a competition")}</h2>
   <label className="block text-sm font-medium">{tr("اسم السباق","Title")}<Input className="mt-1" value={title} maxLength={120} onChange={e=>setTitle(e.target.value)}/></label>
   <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{kinds.map(k=><button key={k.id} type="button" aria-pressed={kind===k.id} className={"rounded-xl p-3 text-sm font-semibold "+k.style+(kind===k.id?" ring-2 ring-emerald-700":"")} onClick={()=>{setKind(k.id);if(k.id==="surah"){setFromAyah("1");setToAyah(String(maxAyah));}}}><k.icon className="mx-auto mb-1" size={22}/>{tr(k.ar,k.en)}</button>)}</div>
   {quranTarget&&<div className="space-y-3 rounded-xl border p-3"><h3 className="font-semibold">{tr("المقطع القرآني الموحد","Common Quran target")}</h3><label className="block text-sm">{tr("السورة","Surah")}<select className={field} value={surah} onChange={e=>{const value=e.target.value;setSurah(value);setFromAyah("1");setToAyah(String(QURAN_SURAHS.find(q=>q.number===Number(value))?.ayahCount??1));}}>{QURAN_SURAHS.map(q=><option key={q.number} value={q.number}>{q.number} — {q.name}</option>)}</select></label><div className="grid grid-cols-2 gap-3"><label className="text-sm">{tr("من الآية","From verse")}<Input type="number" min={1} max={maxAyah} disabled={kind==="surah"} value={kind==="surah"?"1":fromAyah} onChange={e=>setFromAyah(e.target.value)}/></label><label className="text-sm">{tr("إلى الآية","To verse")}<Input type="number" min={1} max={maxAyah} disabled={kind==="surah"} value={kind==="surah"?String(maxAyah):toAyah} onChange={e=>setToAyah(e.target.value)}/></label></div><p className="text-xs text-muted-foreground">{tr("يُستخدم هذا المقطع لاستخراج اقتراح تقييم من السجلات الفعلية، مع مراجعة المعلم أو الإدارة.","This target is used for evidence-based score suggestions, subject to organizer review.")}</p></div>}
   <label className="block text-sm">{tr("نطاق السباق","Scope")}<select className={field} value={scope} onChange={e=>{setScope(e.target.value);setTarget("");}}><option value="class">{tr("حلقة واحدة","One class")}</option>{workspace.canSchool&&<><option value="category">{tr("فئة متقاربة","Class category")}</option><option value="school">{tr("كل المدرسة","Whole school")}</option></>}</select></label>
   {scope!=="school"&&<label className="block text-sm">{tr("المجموعة المشاركة","Participating group")}<select className={field} value={target} onChange={e=>setTarget(e.target.value)}><option value="">{tr("اختر","Select")}</option>{(scope==="category"?workspace.categories:workspace.classes).map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
   <div className="grid grid-cols-2 gap-3"><label className="text-sm">{tr("من","From")}<Input type="date" value={starts} onChange={e=>setStarts(e.target.value)}/></label><label className="text-sm">{tr("إلى","To")}<Input type="date" min={starts} value={ends} onChange={e=>setEnds(e.target.value)}/></label></div>
   <label className="block text-sm">{tr("الهدف وشروط التقييم","Goal and judging criteria")}<textarea className={field} rows={3} value={goal} maxLength={1000} onChange={e=>setGoal(e.target.value)}/></label>
   <label className="block text-sm">{tr("عدد المراكز المتوجة","Winning places")}<select className={field} value={winners} onChange={e=>setWinners(e.target.value)}>{[1,3,5,10].map(n=><option key={n}>{n}</option>)}</select></label>
   <label className="flex gap-2 text-sm"><input type="checkbox" checked={participation} onChange={e=>setParticipation(e.target.checked)}/>{tr("شهادات مشاركة إضافية","Additional participation certificates")}</label>
   <p className="text-xs text-muted-foreground">{tr("تُنشأ شهادات الفائزين بعد اعتماد النتائج. قواعد التقييم تُثبت قبل إطلاق السباق.","Winner certificates are issued after final approval. Scoring rules are fixed before launch.")}</p>
   {message&&<p role="alert" className="text-sm text-red-700">{message}</p>}
   <Button disabled={saving||!validRange||title.trim().length<2||!goal.trim()||!starts||!ends||starts>ends||(scope!=="school"&&!target)} onClick={()=>void submit()}>{tr("حفظ مسودة السباق","Save draft")}</Button>
  </Card>}
  {status==="ready"&&tab==="badges"&&school?.id&&<PerformanceBadges key={school.id+":"+(user?.id??"")} schoolId={school.id} classes={workspace.classes} categories={workspace.categories} canSchool={workspace.canSchool} ar={ar}/>}
  {status==="ready"&&tab==="badges"&&<div className="space-y-4"><h2 className="text-lg font-bold">{tr("أوسمة المسابقات","Competition medals")}</h2><p className="text-sm text-muted-foreground">{tr("شارات مبنية على نتائج المسابقات المعتمدة فقط، دون نقاط وهمية.","Badges reflect finalized competition results only.")}</p>{badgeStatus==="loading"?<p role="status">{tr("جارٍ التحميل…","Loading…")}</p>:badgeStatus==="error"?<p role="alert">{tr("تعذر تحميل الشارات.","Unable to load badges.")}</p>:badges.length===0?<Card className="p-6 text-center">{tr("لم تُكتسب شارات بعد.","No earned badges yet.")}</Card>:<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{badges.map(b=>{const k=kinds.find(item=>item.id===b.kind);const Icon=k?.icon??Award;return <Card key={b.studentId+":"+b.kind} className="space-y-2 p-4"><div className={"inline-flex rounded-2xl p-3 "+(k?.style??"bg-amber-50 text-amber-800")}><Icon size={28}/></div><p className="font-bold">{b.name}</p><p className="text-sm">{k?tr(k.ar,k.en):b.kind}</p><p className="text-xs text-muted-foreground">{tr("مرات التتويج","Awards")}: {b.wins} · {tr("أفضل مركز","Best rank")}: {b.bestRank}</p></Card>;})}</div>}</div>}
  {status==="ready"&&tab==="awards"&&<Card className="space-y-3 p-6"><Award size={42} className="mx-auto text-amber-600"/><h2 className="text-center font-bold">{tr("أرشيف التتويج والشهادات","Awards and certificates")}</h2>{workspace.races.filter(r=>r.status==="completed").length===0?<p className="text-center text-sm text-muted-foreground">{tr("لا توجد مسابقات معتمدة بعد.","No finalized competitions yet.")}</p>:workspace.races.filter(r=>r.status==="completed").map(r=><div key={r.id} className="flex items-center justify-between gap-2 rounded-xl border p-3"><span>{r.title}</span><Button size="sm" variant="outline" onClick={()=>setSelectedRaceId(r.id)}>{tr("عرض الشهادات","View certificates")}</Button></div>)}</Card>}
 </div>;
}
