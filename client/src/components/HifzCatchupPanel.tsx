import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { fetchAllStudentMemorizationRecords, getSurahByNumber, type MemorizationStudent } from "@/lib/memorization";
import { deriveHifzCatchup, countCatchupDays, type CatchupItem, type VerseRange } from "@/lib/hifz-catchup";

type Props = { schoolId: string; branchId: string; classId: string; date: string;
  students: MemorizationStudent[]; revision: number; disabled: boolean;
  onSelect: (item: CatchupItem, range: VerseRange) => void };
export default function HifzCatchupPanel({schoolId,branchId,classId,date,students,revision,disabled,onSelect}: Props) {
  const [open,setOpen] = useState(false);
  const [items,setItems] = useState<CatchupItem[]>([]);
  const [status,setStatus] = useState<"loading"|"ready"|"error">("loading");
  const [retry,setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setItems([]); setStatus("loading");
    const load = async () => {
      const found: CatchupItem[] = [];
      for (let offset=0; offset<students.length; offset+=4) {
        if (!active) return;
        const batch = await Promise.all(students.slice(offset,offset+4).map(s=>fetchAllStudentMemorizationRecords(schoolId,branchId,classId,s.id)));
        for (const records of batch) found.push(...deriveHifzCatchup(records,date));
      }
      if (active) {setItems(found);setStatus("ready");}
    };
    void load().catch(()=>{if(active) setStatus("error");});
    return ()=>{active=false;};
  },[schoolId,branchId,classId,date,students,revision,retry]);
  const affected = students.filter(s=>items.some(i=>i.studentId===s.id));
  return <Card className="space-y-3 p-4" dir="rtl">
    <Button type="button" variant="outline" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>
      المستدرك {status==="ready" ? "("+affected.length+")" : ""}
    </Button>
    {open && <div className="space-y-3">
      <p className="text-sm text-muted-foreground">المقاطع غير المنجزة المسجلة في الحفظ الجديد. الغياب دون مقطع مقرر موثق لا يدخل في هذه القائمة.</p>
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
