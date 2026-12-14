import { useEffect, useMemo, useState } from "react";
import { getSupabaseClient } from "@/lib/supabase";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { fetchAllStudentMemorizationRecords, getSurahByNumber, getTodayInputValue, QURAN_SURAHS, type MemorizationStudent } from "@/lib/memorization";
import { confirmCatchupAbsence, fetchCatchupAbsences, fetchCatchupTargets, type CatchupAbsence } from "@/lib/hifz-catchup-attendance";
import { deriveHifzCatchup, deriveAbsenceTargetCandidates, countCatchupDays, type CatchupItem, type VerseRange, type HifzAssignedTarget, type HifzRecord } from "@/lib/hifz-catchup";

type Props = { schoolId: string; branchId: string; classId: string; date: string;
  students: MemorizationStudent[]; revision: number; disabled: boolean;
  onSelect: (item: CatchupItem, range: VerseRange) => void };
type LoadStatus="loading"|"ready"|"error";
export default function HifzCatchupPanel({schoolId,branchId,classId,date,students,revision,disabled,onSelect}: Props) {
  const [open,setOpen]=useState(false);
  const [status,setStatus]=useState<LoadStatus>("loading");
  const [targetStatus,setTargetStatus]=useState<LoadStatus>("loading");
  const [absenceStatus,setAbsenceStatus]=useState<LoadStatus|"unavailable">("loading");
  const [retry,setRetry]=useState(0);
  const [absenceReview,setAbsenceReview]=useState(false);
  const [absences,setAbsences]=useState<CatchupAbsence[]>([]);
  const [targets,setTargets]=useState<HifzAssignedTarget[]>([]);
  const [records,setRecords]=useState<HifzRecord[]>([]);
  const [selected,setSelected]=useState<CatchupAbsence|null>(null);
  const [surah,setSurah]=useState("1");
  const [start,setStart]=useState("");
  const [end,setEnd]=useState("");
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  const [failure,setFailure]=useState("");
  useEffect(()=>{
    let live=true,checking=false,last:string|null|undefined;
    const check=async()=>{
      if(!live||checking||document.hidden)return;
      checking=true;
      try{
        const {data,error}=await getSupabaseClient().rpc("get_hifz_paper_revision",{
          target_school_id:schoolId,target_branch_id:branchId,target_class_id:classId,target_date:date
        });
        if(!live||error)return;
        if(last!==undefined&&last!==data)setRetry(v=>v+1);
        last=data;
      }catch{/* Network recovery is retried on focus and on the next tick. */}
      finally{checking=false;}
    };
    const timer=window.setInterval(check,30000);
    window.addEventListener("focus",check);
    document.addEventListener("visibilitychange",check);
    let channel:BroadcastChannel|undefined;
    try{
      channel=new BroadcastChannel("qos-hifz");
      channel.onmessage=({data})=>{
        if(data?.schoolId===schoolId&&data.classId===classId&&data.date<=date)setRetry(v=>v+1);
      };
    }catch{/* Polling remains available. */}
    void check();
    return ()=>{
      live=false;channel?.close();window.clearInterval(timer);
      window.removeEventListener("focus",check);
      document.removeEventListener("visibilitychange",check);
    };
  },[schoolId,branchId,classId,date]);
  useEffect(()=>{
    let active=true;
    setAbsences([]);setTargets([]);setRecords([]);
    setStatus("loading");setTargetStatus("loading");setAbsenceStatus("loading");
    void fetchCatchupAbsences(schoolId,branchId,classId,date).then(rows=>{
      if(!active)return;
      if(rows===null){setAbsenceStatus("unavailable");return;}
      setAbsences(rows);setAbsenceStatus("ready");
    }).catch(()=>{if(active)setAbsenceStatus("error");});
    void fetchCatchupTargets(schoolId,branchId,classId,date).then(rows=>{
      if(active){setTargets(rows);setTargetStatus("ready");}
    }).catch(()=>{if(active)setTargetStatus("error");});
    const load=async()=>{
      const loaded:HifzRecord[]=[];
      for(let offset=0;offset<students.length;offset+=4){
        if(!active)return;
        const batch=await Promise.all(students.slice(offset,offset+4).map(s=>fetchAllStudentMemorizationRecords(schoolId,branchId,classId,s.id)));
        for(const rows of batch)loaded.push(...rows);
      }
      if(active){setRecords(loaded);setStatus("ready");}
    };
    void load().catch(()=>{if(active)setStatus("error");});
    return()=>{active=false;};
  },[schoolId,branchId,classId,date,students,revision,retry]);
  const candidates=useMemo(()=>status==="ready" && absenceStatus==="ready" && targetStatus==="ready"
    ? deriveAbsenceTargetCandidates(targets,absences,records,date).filter(t=>students.some(s=>s.id===t.studentId)):[],
    [status,absenceStatus,targetStatus,targets,absences,records,date,students]);
  const items=useMemo(()=>{
    if(status!=="ready" || targetStatus==="loading")return [];
    const failed=students.flatMap(s=>deriveHifzCatchup(records.filter(r=>r.studentId===s.id),date,targets));
    return [...failed,...candidates].sort((a,b)=>a.date.localeCompare(b.date));
  },[status,targetStatus,students,records,date,targets,candidates]);
  const affected=students.filter(s=>items.some(i=>i.studentId===s.id));
  const complete=status==="ready" && targetStatus==="ready" && absenceStatus==="ready";
  const showCount=status==="ready" && targetStatus!=="loading";
  const today=getTodayInputValue();
  const max=getSurahByNumber(Number(surah)).ayahCount;
  const valid=Number.isInteger(Number(start))&&Number.isInteger(Number(end))&&Number(start)>=1&&Number(end)>=Number(start)&&Number(end)<=max;
  async function confirmPassage(){
    if(!selected || !valid || disabled || busy || date!==today)return;
    setBusy(true);setNotice("");setFailure("");
    try{
      await confirmCatchupAbsence(schoolId,branchId,classId,selected,Number(surah),Number(start),Number(end));
      setNotice("تم توثيق المقطع المتبقي وربطه بحصة الغياب.");
      setSelected(null);setRetry(v=>v+1);
    }catch(error){
      const message=String((error as {message?:string})?.message??error);
      setFailure(message.includes("HIFZ_ABSENCE_TARGET_OVERLAP")||message.includes("HIFZ_ABSENCE_ALREADY_COVERED")
        ? "المقطع يتداخل مع تكليف سابق أو حفظ منجز. حدد الآيات المتبقية فقط."
        : "تعذر توثيق المستدرك. تحقق من الاتصال والصلاحيات وحالة الغياب ثم أعد المحاولة.");
    }finally{setBusy(false);}
  }
  return <Card className="space-y-3 p-4" dir="rtl">
    <Button type="button" variant="outline" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>
      المستدرك {showCount ? "("+affected.length+")":""}
    </Button>
    {open && <div className="space-y-3">
      <p className="text-sm text-muted-foreground">المقاطع غير المنجزة من الحفظ الجديد والتكاليف الموثقة المرتبطة بالغياب. الغياب دون مقطع موثق لا يحتسب استدراكا.</p>
      {(status==="loading"||targetStatus==="loading"||absenceStatus==="loading") && <p role="status">جارٍ حساب المستدرك...</p>}
      {(status==="error"||targetStatus==="error"||absenceStatus==="error") && <div role="alert" className="text-sm">
        تعذر تحميل بعض بيانات المستدرك. <Button type="button" variant="outline" onClick={()=>setRetry(v=>v+1)}>إعادة المحاولة</Button>
      </div>}
      {absenceStatus==="unavailable" && <p className="text-sm">لا تتوفر صلاحية عرض الغيابات.</p>}
      {showCount && <>
        <p className="font-bold">{affected.length} تلميذ · {affected.reduce((n,s)=>n+countCatchupDays(items.filter(i=>i.studentId===s.id)),0)} يوم حصة متبقٍ للتلاميذ</p>
        {!complete && <p className="text-xs text-amber-700">العدد جزئي إلى أن يكتمل تحميل جميع المصادر.</p>}
        {!affected.length && complete && <p>لا توجد مقاطع غير منجزة موثقة.</p>}
        {affected.map(s=><div key={s.id} className="space-y-2 rounded-lg border p-3">
          <h3 className="font-bold">{s.fullName} — {countCatchupDays(items.filter(i=>i.studentId===s.id))} يوم حصة</h3>
          {items.filter(i=>i.studentId===s.id).map(i=><div key={i.sourceId} className="space-y-1 text-sm">
            <p>{i.date} · سورة {getSurahByNumber(i.surahNumber).name}</p>
            <p className="text-xs text-muted-foreground">{"attendanceSessionId" in i?"تكليف مرتبط بالغياب":"حفظ غير منجز"}</p>
            {i.remaining.map(r=><Button key={r.start+":"+r.end} type="button" variant="outline"
              disabled={disabled||busy||i.date>=date||absences.some(a=>a.studentId===s.id&&a.date===date)}
              onClick={()=>onSelect(i,r)}>استدراك الآيات {r.start}–{r.end}</Button>)}
          </div>)}
        </div>)}
      </>}
      <Button type="button" variant="outline" aria-expanded={absenceReview} onClick={()=>setAbsenceReview(v=>!v)}>مراجعة الغيابات السابقة</Button>
      {absenceReview && absenceStatus==="ready" && <div className="space-y-3 rounded-lg border p-3">
        <p className="text-sm">حدد الآيات المتبقية من الحصة الغائبة بعد التحقق من البرنامج الأصلي. لا يغير ذلك سجل الغياب.</p>
        {notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}
        {failure && <p role="alert" className="text-sm text-red-700">{failure}</p>}
        {selected && <div className="space-y-2 rounded-md border p-3">
          <p className="font-bold">{students.find(s=>s.id===selected.studentId)?.fullName} · {selected.date}</p>
          <label className="block text-sm">السورة
            <select className="mt-1 h-10 w-full rounded-md border bg-background px-2" value={surah} disabled={busy} onChange={e=>{setSurah(e.target.value);setStart("");setEnd("");}}>
              {QURAN_SURAHS.map(s=><option key={s.number} value={s.number}>{s.name}</option>)}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-sm">من الآية<Input type="number" min={1} max={max} value={start} disabled={busy} onChange={e=>setStart(e.target.value)}/></label>
            <label className="text-sm">إلى الآية<Input type="number" min={1} max={max} value={end} disabled={busy} onChange={e=>setEnd(e.target.value)}/></label>
          </div>
          <Button type="button" disabled={!valid||disabled||busy||date!==today} onClick={()=>void confirmPassage()}>تأكيد المقطع المتبقي</Button>
          <Button type="button" variant="ghost" disabled={busy} onClick={()=>{setSelected(null);setFailure("");}}>إلغاء</Button>
        </div>}
        {!students.some(s=>absences.some(a=>a.studentId===s.id)) && <p>لا توجد غيابات مسجلة للتلاميذ الحاليين.</p>}
        {students.filter(s=>absences.some(a=>a.studentId===s.id)).map(s=><div key={s.id} className="space-y-2 border-b pb-2">
          <p className="font-bold">{s.fullName}</p>
          {absences.filter(a=>a.studentId===s.id).map(a=><div key={a.sessionId} className="flex flex-wrap items-center gap-2 text-sm">
            <span>{a.date} · {a.status==="absent"?"غائب":"غياب مبرر"}</span>
            <Button type="button" size="sm" variant="outline" disabled={disabled||busy||date!==today||!complete}
              onClick={()=>{setSelected(a);setSurah("1");setStart("");setEnd("");setNotice("");setFailure("");}}>تحديد المقطع</Button>
          </div>)}
        </div>)}
      </div>}
    </div>}
  </Card>;
}
