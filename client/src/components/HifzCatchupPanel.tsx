import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { fetchAllStudentMemorizationRecords, getSurahByNumber, type MemorizationStudent } from "@/lib/memorization";
import { fetchCatchupAbsences, fetchCatchupTargets, type CatchupAbsence } from "@/lib/hifz-catchup-attendance";
import { deriveHifzCatchup, deriveAbsenceTargetCandidates, countCatchupDays, type CatchupItem, type VerseRange, type HifzAssignedTarget, type HifzRecord } from "@/lib/hifz-catchup";

type Props = { schoolId: string; branchId: string; classId: string; date: string;
  students: MemorizationStudent[]; revision: number; disabled: boolean;
  onSelect: (item: CatchupItem, range: VerseRange) => void };
export default function HifzCatchupPanel({schoolId,branchId,classId,date,students,revision,disabled,onSelect}: Props) {
  const [open,setOpen] = useState(false);
  const [items,setItems] = useState<CatchupItem[]>([]);
  const [status,setStatus] = useState<"loading"|"ready"|"error">("loading");
  const [retry,setRetry] = useState(0);
  const [absenceReview,setAbsenceReview] = useState(false);
  const [absences,setAbsences] = useState<CatchupAbsence[]>([]);
  const [targets,setTargets] = useState<HifzAssignedTarget[]>([]);
  const [records,setRecords] = useState<HifzRecord[]>([]);
  const [absenceStatus,setAbsenceStatus] = useState<"loading"|"ready"|"unavailable"|"error">("loading");
  useEffect(()=>{
    if(!open || !absenceReview) return;
    let active=true;
    setAbsences([]);setTargets([]);setAbsenceStatus("loading");
    void Promise.all([fetchCatchupAbsences(schoolId,branchId,classId,date),fetchCatchupTargets(schoolId,branchId,classId,date)]).then(([rows,assigned])=>{
      if(!active) return;
      if(rows===null){setAbsenceStatus("unavailable");return;}
      setAbsences(rows);setTargets(assigned);setAbsenceStatus("ready");
    }).catch(()=>{if(active)setAbsenceStatus("error");});
    return ()=>{active=false;};
  },[open,absenceReview,schoolId,branchId,classId,date,retry,revision]);
  useEffect(() => {
    let active = true;
    setItems([]); setRecords([]); setStatus("loading");
    setTargets([]);
    const load = async () => {
      const found: CatchupItem[] = [];
      const loaded:HifzRecord[]=[];
      // Target lookup is optional for regular failed-hifz records. Never suppress a failure if it cannot be verified.
      const knownTargets=await fetchCatchupTargets(schoolId,branchId,classId,date).catch(()=>[]);
      for (let offset=0; offset<students.length; offset+=4) {
        if (!active) return;
        const batch = await Promise.all(students.slice(offset,offset+4).map(s=>fetchAllStudentMemorizationRecords(schoolId,branchId,classId,s.id)));
        for (const records of batch) {loaded.push(...records);found.push(...deriveHifzCatchup(records,date,knownTargets));}
      }
      if (active) {setItems(found);setRecords(loaded);setStatus("ready");}
    };
    void load().catch(()=>{if(active) setStatus("error");});
    return ()=>{active=false;};
  },[schoolId,branchId,classId,date,students,revision,retry]);
  const candidates = status==="ready" && absenceStatus==="ready" ? deriveAbsenceTargetCandidates(targets,absences,records,date).filter(t=>students.some(s=>s.id===t.studentId)) : [];
  const affected = students.filter(s=>items.some(i=>i.studentId===s.id));
  return <Card className="space-y-3 p-4" dir="rtl">
    <Button type="button" variant="outline" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>
      المستدرك {status==="ready" ? "("+affected.length+")" : ""}
    </Button>
    {open && <div className="space-y-3">
      <p className="text-sm text-muted-foreground">المقاطع غير المنجزة المسجلة في الحفظ الجديد. الغياب دون مقطع مقرر موثق لا يدخل في هذه القائمة.</p>
      <Button type="button" variant="outline" aria-expanded={absenceReview} onClick={()=>setAbsenceReview(v=>!v)}>مراجعة الغيابات السابقة</Button>
      {absenceReview && <div className="space-y-2 rounded-lg border p-3">
        <p className="text-sm">هذه غيابات مسجلة للمراجعة فقط؛ لا تُحتسب ضمن المستدرك دون تحديد المقطع الأصلي.</p>
        {absenceStatus==="loading" && <p role="status">جارٍ تحميل الغيابات...</p>}
        {absenceStatus==="unavailable" && <p>لا تتوفر صلاحية عرض الغيابات.</p>}
        {absenceStatus==="error" && <p role="alert">تعذر تحميل الغيابات. <Button type="button" variant="outline" onClick={()=>setRetry(v=>v+1)}>إعادة المحاولة</Button></p>}
        {absenceStatus==="ready" && <>
          {status==="ready" && <div className="space-y-2 rounded-md border p-2">
            <h3 className="font-bold">تكاليف حفظ موثقة مستحقة في أيام الغياب</h3>
            <p className="text-sm">هذه تكاليف سابقة مثبتة، وليست إثباتا لمقطع الحصة الجماعية. تحقق من المقطع قبل تسجيل الاستدراك.</p>
            {!candidates.length && <p className="text-sm">لا توجد تكاليف غير مكتملة مطابقة لأيام الغياب.</p>}
            {candidates.map(t=><div key={t.sourceId} className="space-y-1 border-b pb-2">
              <p className="font-bold">{students.find(s=>s.id===t.studentId)?.fullName}</p>
              <p className="text-sm">{t.date} · سورة {getSurahByNumber(t.surahNumber).name}</p>
              {t.remaining.map(r=><Button key={r.start+":"+r.end} type="button" variant="outline" disabled={disabled} onClick={()=>onSelect(t,r)}>استدراك الآيات {r.start}–{r.end}</Button>)}
            </div>)}
          </div>}
          {!students.some(s=>absences.some(a=>a.studentId===s.id)) && <p>لا توجد غيابات مسجلة للتلاميذ الحاليين.</p>}
          {students.filter(s=>absences.some(a=>a.studentId===s.id)).map(s=><div key={s.id} className="border-b pb-2">
            <p className="font-bold">{s.fullName}</p>
            {absences.filter(a=>a.studentId===s.id).map(a=><p key={a.sessionId} className="text-sm">{a.date} · {a.status==="absent"?"غائب":"غياب مبرر"}</p>)}
          </div>)}
        </>}
      </div>}
      {status==="loading" && <p role="status">جارٍ حساب المستدرك...</p>}
      {status==="error" && <div role="alert">تعذر تحميل المستدرك. لا يمكن تأكيد القائمة دون اتصال. <Button type="button" variant="outline" onClick={()=>setRetry(v=>v+1)}>إعادة المحاولة</Button></div>}
      {status==="ready" && <>
        <p className="font-bold">{affected.length} تلميذ · {affected.reduce((n,s)=>n+countCatchupDays(items.filter(i=>i.studentId===s.id)),0)} يوم حصة متبقٍ للتلاميذ</p>
        {!affected.length && <p>لا توجد مقاطع غير منجزة موثقة.</p>}
        {affected.map(s=><div key={s.id} className="space-y-2 rounded-lg border p-3">
          <h3 className="font-bold">{s.fullName} — {countCatchupDays(items.filter(i=>i.studentId===s.id))} يوم حصة</h3>
          {items.filter(i=>i.studentId===s.id).map(i=><div key={i.sourceId} className="space-y-1 text-sm">
            <p>{i.date} · سورة {getSurahByNumber(i.surahNumber).name}</p>
            {i.remaining.map(r=><Button key={r.start+":"+r.end} type="button" variant="outline" disabled={disabled} onClick={()=>onSelect(i,r)}>استدراك الآيات {r.start}–{r.end}</Button>)}
          </div>)}
        </div>)}
      </>}
    </div>}
  </Card>;
}
