import { useEffect,useMemo,useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getSupabaseClient } from "@/lib/supabase";
import { getSurahByNumber } from "@/lib/memorization";
import { paperCatchupCandidates,paperCatchupDays,paperCatchupMatches,type PaperCatchupContext,type PaperCatchupAttempt,type PaperCatchupCandidate } from "@/lib/paper-hifz-catchup";
import type { PaperSheet } from "@/lib/paper-followup";

type ReviewRow={studentId:string;marks:{attendance:string};catchup?:PaperCatchupAttempt[]};
type Props={schoolId:string;sheet:PaperSheet;rows:ReviewRow[]|null;disabled:boolean;ar:boolean;onChange:(studentId:string,attempts:PaperCatchupAttempt[])=>void};
const grades=[["","اختر التقييم","Choose grade"],["5","ممتاز","Excellent"],["4","جيد","Good"],["3","حسن","Fair"],["2","متوسط","Average"],["1","يعيد","Repeat"],["fail","لم يستظهر","Not memorized"]];
export default function PaperHifzCatchup({schoolId,sheet,rows,disabled,ar,onChange}:Props){
 const tr=(a:string,b:string)=>ar?a:b;
 const [context,setContext]=useState<PaperCatchupContext|null>(null);
 const [state,setState]=useState<"idle"|"loading"|"ready"|"error">("idle");
 const [revision,setRevision]=useState(0);
 const [opened,setOpened]=useState(false);
 const [reviewed,setReviewed]=useState(false);
 useEffect(()=>{
   if(!opened&&!rows)return;
   let live=true;setState("loading");setContext(null);
   void getSupabaseClient().rpc("get_paper_hifz_catchup_context",{target_school_id:schoolId,target_sheet_id:sheet.id}).then(({data,error})=>{
     if(error||!data||!Array.isArray(data.records)||!Array.isArray(data.targets)||!Array.isArray(data.absences))throw Error("invalid");
     if(live){setContext(data as PaperCatchupContext);setState("ready");}
   }).catch(()=>{if(live)setState("error");});
   return()=>{live=false;};
 },[schoolId,sheet.id,opened,Boolean(rows),revision]);
 const roster=useMemo(()=>sheet.roster.map(s=>({...s,items:context?paperCatchupCandidates(context,s.id,sheet.date):[]})),[context,sheet]);
 const affected=roster.filter(s=>s.items.length);
 function print(){
   if(state!=="ready"||!affected.length)return;
   const w=window.open("","_blank");if(!w)return;
   const d=w.document;d.title="QuranOS — Hifz catch-up";
   d.documentElement.dir=ar?"rtl":"ltr";
   const style=d.createElement("style");style.textContent="@page{size:A4 landscape;margin:12mm}body{font:14px Tahoma,Arial,sans-serif;color:#111}h1{font-size:22px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #666;padding:7px;vertical-align:top}th{background:#eee}tr{break-inside:avoid}thead{display:table-header-group}small{font:9px monospace}td.blank{min-width:90px;height:40px}";d.head.append(style);
   const add=(tag:string,text:string,parent:HTMLElement=d.body)=>{const el=d.createElement(tag);el.textContent=text;parent.append(el);return el;};
   add("h1",tr("ملحق كشف المستدرك","Catch-up supplement"));
   add("p",sheet.className+" — "+sheet.teacherName+" — "+sheet.date+" — "+sheet.page+"/"+sheet.total);
   add("small",sheet.id);
   add("p",tr("اكتب الآيات التي استظهرها التلميذ اليوم والتقييم والأخطاء. تُراجع هذه الورقة يدويًا مع الكشف الرئيسي ولا تُمسح ككشف حضور.","Write the verses recited today, grade and errors. Review this supplement manually with the original sheet; it is not an attendance scan."));
   const table=d.createElement("table"),head=d.createElement("thead"),h=d.createElement("tr"),body=d.createElement("tbody");d.body.append(table);table.append(head,body);head.append(h);
   [tr("التلميذ / الحصص","Student / days"),tr("الحصة الأصلية","Original day"),tr("المقطع المطلوب","Required passage"),tr("المقطع المستدرك اليوم","Recited today"),tr("التقييم","Grade"),tr("الأخطاء والملاحظات","Errors and notes")].forEach(s=>add("th",s,h));
   for(const s of affected)for(const item of s.items)for(const range of item.remaining){
     const row=d.createElement("tr");body.append(row);
     add("td",s.name+" / "+paperCatchupDays(s.items),row);
     const original=add("td",item.date,row);original.append(d.createElement("br"));add("small",item.sourceId,original);
     add("td",getSurahByNumber(item.surahNumber).name+" "+range.start+"–"+range.end,row);
     for(let i=0;i<3;i++)add("td","",row).className="blank";
   }
   add("p",tr("إمضاء المعلم: ....................................","Teacher signature: ...................................."));
   w.opener=null;w.focus();w.print();
 }
 const candidatesFor=(id:string)=>roster.find(s=>s.id===id)?.items??[];
 const addAttempt=(row:ReviewRow,item:PaperCatchupCandidate,start:number,end:number)=>{
   const a:PaperCatchupAttempt={sourceKind:item.sourceKind,sourceId:item.sourceId,sourceDate:item.date,surah:item.surahNumber,start,end,mark:"",errors:0,notes:""};
   onChange(row.studentId,[...(row.catchup??[]),a]);
 };
 const patch=(row:ReviewRow,i:number,p:Partial<PaperCatchupAttempt>)=>{onChange(row.studentId,(row.catchup??[]).map((a,n)=>n===i?{...a,...p}:a));};
 return <div className="space-y-3 rounded-xl border p-3">
   <div className="flex flex-wrap items-center justify-between gap-2">
     <h3 className="font-bold">{tr("ملحق المستدرك","Catch-up supplement")}</h3>
     <Button type="button" size="sm" variant="outline" disabled={disabled||sheet.committed} onClick={()=>setOpened(v=>!v)}>{tr("عرض المستدرك","Show catch-up")}</Button>
   </div>
   <p className="text-xs text-muted-foreground">{tr("ملحق اختياري مستقل عن خانات القراءة الآلية. تُنقل نتائجه من الورقة يدويًا ثم تعتمد مع الكشف الرئيسي دون إعادة تسجيل الحضور.","Optional supplement separate from automatic mark reading. Transcribe its results manually, then commit with the original sheet without recording attendance again.")}</p>
   {(opened||rows)&&<>
     {state==="loading"&&<p role="status">{tr("جارٍ تحميل المستدرك","Loading catch-up")}</p>}
     {state==="error"&&<p role="alert">{tr("تعذر تحميل المستدرك.","Unable to load catch-up.")} <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={()=>setRevision(v=>v+1)}>{tr("إعادة المحاولة","Retry")}</Button></p>}
     {state==="ready"&&<>
       <p className="text-sm">{affected.length} {tr("تلميذ لديه مستدرك","students with catch-up")} · {affected.reduce((sum,s)=>sum+paperCatchupDays(s.items),0)} {tr("يوم حصة","session days")}</p>
       <Button type="button" variant="outline" disabled={disabled||!affected.length} onClick={print}>{tr("طباعة ملحق المستدرك","Print catch-up supplement")}</Button>
       {!rows&&affected.map(s=><div key={s.id} className="border-t pt-2 text-sm"><b>{s.name} — {paperCatchupDays(s.items)}</b>{s.items.map(item=><p key={item.sourceId}>{item.date} · {getSurahByNumber(item.surahNumber).name} · {item.remaining.map(r=>r.start+"–"+r.end).join(" / ")}</p>)}</div>)}
     </>}
     {rows&&<div className="space-y-3">
       <p className="text-sm">{tr("بعد قراءة الكشف الرئيسي، اختر فقط المقاطع التي قيّمها المعلم في الملحق الورقي. لا تضف نتيجة للغائب.","After reading the original sheet, select only passages assessed on the supplement. Do not assess absent students.")}</p>
       {rows.filter(r=>r.catchup?.length||candidatesFor(r.studentId).length).map(row=>{
         const items=candidatesFor(row.studentId),attempts=row.catchup??[],eligible=["present","late"].includes(row.marks.attendance);
         return <div key={row.studentId} className="space-y-2 rounded-lg border p-2">
           <h4 className="font-bold">{sheet.roster.find(s=>s.id===row.studentId)?.name}</h4>
           {eligible&&state==="ready"&&items.flatMap(item=>item.remaining.map(range=><Button key={item.sourceId+":"+range.start+":"+range.end} type="button" size="sm" variant="outline"
             disabled={disabled||attempts.length>=20||attempts.some(a=>a.sourceId===item.sourceId&&a.start===range.start&&a.end===range.end)}
             onClick={()=>addAttempt(row,item,range.start,range.end)}>{item.date} · {getSurahByNumber(item.surahNumber).name} {range.start}–{range.end}</Button>))}
           {attempts.map((attempt,i)=><div key={i} className="space-y-2 rounded border bg-muted/20 p-2">
             <p className="text-sm">{attempt.sourceDate} · {getSurahByNumber(attempt.surah).name}</p>
             {(!eligible||(state==="ready"&&!paperCatchupMatches(attempt,items)))&&<p role="alert" className="text-xs text-destructive">{tr("المقطع غير متاح الآن أو التلميذ غائب. راجع البيانات أو احذف النتيجة.","Passage is no longer available or student is absent. Review or remove the result.")}</p>}
             <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
               <label className="text-xs">{tr("من الآية","From verse")}<Input type="number" min={1} value={attempt.start||""} disabled={disabled} onChange={e=>patch(row,i,{start:Number(e.target.value)})}/></label>
               <label className="text-xs">{tr("إلى الآية","To verse")}<Input type="number" min={1} value={attempt.end||""} disabled={disabled} onChange={e=>patch(row,i,{end:Number(e.target.value)})}/></label>
               <label className="text-xs">{tr("التقييم","Grade")}<select className="h-10 w-full rounded-md border bg-background" value={attempt.mark} disabled={disabled} onChange={e=>patch(row,i,{mark:e.target.value})}>{grades.map(([v,a,b])=><option key={v} value={v}>{tr(a,b)}</option>)}</select></label>
               <label className="text-xs">{tr("الأخطاء","Errors")}<Input type="number" min={0} max={100} value={attempt.errors} disabled={disabled} onChange={e=>patch(row,i,{errors:Number(e.target.value)})}/></label>
             </div>
             <label className="text-xs">{tr("ملاحظات","Notes")}<Input maxLength={800} value={attempt.notes} disabled={disabled} onChange={e=>patch(row,i,{notes:e.target.value})}/></label>
             <Button type="button" size="sm" variant="ghost" disabled={disabled} onClick={()=>{onChange(row.studentId,attempts.filter((_,n)=>n!==i));}}>{tr("حذف النتيجة","Remove result")}</Button>
           </div>)}
         </div>;
       })}
     </div>}
   </>}
 </div>;
}
