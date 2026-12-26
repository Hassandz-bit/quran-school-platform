import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { getSupabaseClient } from "@/lib/supabase";
import { fetchStaffAttendanceCandidates, fetchStaffAttendanceRecords, saveStaffAttendance } from "@/lib/staff-attendance";
import { buildStaffBatchRows, canSaveStaffBatchRow, hasStaffBatchRecord, staffBatchUnits, type BatchAttendanceRow, type StaffScheduleOption } from "@/lib/staff-attendance-batch";
import { useLocale } from "@/contexts/LocaleContext";

const labels = {present:"حاضر", late:"متأخر", partial:"حضور جزئي", absent:"غائب", excused:"غياب مبرر", leave:"إجازة"};
const unitLabels = {session:"حصة", day:"يوم", hour:"ساعة", task:"مهمة"};

export default function StaffAttendanceBatch({schoolId, branchId, date, parentBusy, onSaved, onBusyChange}: {
  schoolId: string; branchId: string | null; date: string; parentBusy: boolean; onSaved: () => Promise<void>; onBusyChange: (busy: boolean) => void;
}) {
  const {locale} = useLocale();
  const tr = (ar: string, en: string) => locale === "ar" ? ar : en;
  const [rows,setRows] = useState<BatchAttendanceRow[]>([]);
  const [loading,setLoading] = useState(true), [saving,setSaving] = useState(false), [error,setError] = useState(false), [message,setMessage] = useState("");
  const [reload,setReload] = useState(0);
  const running = useRef(false), live = useRef(true);
  useEffect(() => { live.current=true; return () => { live.current=false; }; }, []);
  useEffect(() => {
    let active = true; setLoading(true); setError(false); setRows([]);
    if (!date) { setLoading(false); return; }
    void Promise.all([
      fetchStaffAttendanceCandidates(schoolId,branchId), fetchStaffAttendanceRecords(schoolId,branchId,date,date),
      getSupabaseClient().rpc("list_staff_work_schedules",{target_school_id:schoolId,target_branch_id:branchId}),
    ]).then(([candidates,records,schedules]) => {
      if (schedules.error) throw schedules.error;
      if (active) setRows(buildStaffBatchRows(candidates,(schedules.data??[]) as StaffScheduleOption[],records,date));
    }).catch(() => {if(active)setError(true);}).finally(()=>{if(active)setLoading(false);});
    return ()=>{active=false;};
  },[schoolId,branchId,date,reload]);
  const patch = (key: string, update: Partial<BatchAttendanceRow>) => setRows(old=>old.map(r=>r.key===key?{...r,...update}:r));
  const groups = [...new Set(rows.map(row=>row.candidate.jobLabel))].sort((a,b)=>a.localeCompare(b,"ar"));
  const selected = rows.filter(r=>!r.saved && canSaveStaffBatchRow(r) && r.status);
  const valid = selected.length>0 && selected.every(r=>staffBatchUnits(r)!==null);
  const submit = async () => {
    if (!valid || parentBusy || running.current || loading || error || !navigator.onLine) return;
    running.current=true;setSaving(true);onBusyChange(true);setMessage("");
    let saved=0;
    try {
      // Refresh the exact day before writing; avoid stale UI and accidental duplicate retries.
      const existing = await fetchStaffAttendanceRecords(schoolId,branchId,date,date);
      for (const row of selected) {
        if (!live.current) break;
        if (!navigator.onLine) throw new Error("OFFLINE");
        if (hasStaffBatchRecord(row,existing,date)) {patch(row.key,{saved:true,status:""});continue;}
        await saveStaffAttendance({schoolId,branchId,candidate:row.candidate,date,unitKind:row.unitKind,
          units:staffBatchUnits(row)!,status:row.status as Exclude<BatchAttendanceRow["status"],"">,sessionLabel:row.sessionLabel,note:row.note});
        saved++;patch(row.key,{saved:true,status:""});
      }
      if(live.current)setMessage(`${tr("تم حفظ السجلات:","Records saved:")} ${saved}`);
    } catch {
      // An interrupted network request might have committed. Re-read the day before allowing any retry.
      if(live.current){
        setMessage(`${tr("توقف الحفظ بعد عدد السجلات المؤكدة:","Saving stopped after confirmed records:")} ${saved}. ${tr("راجع السجل المحدّث قبل إعادة التسجيل.","Review the refreshed records before retrying.")}`);
        try {
          const records=await fetchStaffAttendanceRecords(schoolId,branchId,date,date);
          if(live.current)setRows(old=>old.map(r=>hasStaffBatchRecord(r,records,date)?{...r,saved:true,status:""}:r));
        } catch { if(live.current)setError(true); }
      }
    } finally {
      running.current=false;
      if(live.current){setSaving(false);onBusyChange(false);await onSaved();}
    }
  };
  return <Card className="space-y-4 p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold text-[#173B2D]">{tr("كشف حضور الموظفين حسب الوظيفة","Staff attendance by job")}</h2><Button type="button" variant="outline" size="sm" disabled={saving||loading} onClick={()=>setReload(n=>n+1)}>{tr("تحديث","Refresh")}</Button></div>
    {loading ? <p role="status" className="text-sm">{tr("جارٍ تحميل الموظفين...","Loading staff...")}</p> : error ? <p role="alert" className="text-sm text-amber-800">{tr("تعذر تحميل سجلات اليوم. حدّث البيانات قبل الحفظ.","Could not load today's records. Refresh before saving.")}</p> : !rows.length ? <p className="text-sm">{tr("لا يوجد موظفون في هذا النطاق.","No staff in this scope.")}</p> : <>
      {groups.map(group=><section key={group} className="space-y-2 rounded-lg border p-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{group}</h3><Button type="button" size="sm" variant="outline" disabled={saving} onClick={()=>setRows(old=>old.map(r=>r.candidate.jobLabel===group&&!r.saved&&canSaveStaffBatchRow(r)&&!r.status?{...r,status:"present"}:r))}>{tr("تحديد غير المسجلين حاضرين","Mark unselected as present")}</Button></div>
        {rows.filter(r=>r.candidate.jobLabel===group).map(row=><div key={row.key} className="grid gap-2 rounded-lg bg-muted/40 p-2 sm:grid-cols-[1.5fr_1fr_0.75fr_1fr]">
          <div className="space-y-1"><div className="font-medium text-sm">{row.candidate.fullName}</div><div className="text-xs text-muted-foreground">{[unitLabels[row.unitKind],row.sessionLabel,row.scheduleTime].filter(Boolean).join(" · ")}</div>{row.candidate.payeeKind==="teacher"&&row.unitKind==="session"&&!row.scheduleTime&&!row.saved&&canSaveStaffBatchRow(row)&&<Input aria-label={tr("اسم الحصة","Session name")} placeholder={tr("اسم الحصة","Session name")} maxLength={120} value={row.sessionLabel} disabled={saving} onChange={e=>patch(row.key,{sessionLabel:e.target.value})}/>}</div>
          {row.saved ? <div className="self-center text-sm font-medium text-emerald-700 sm:col-span-3">{tr("مسجل مسبقًا","Already recorded")}</div> : !canSaveStaffBatchRow(row) ? <div className="self-center text-sm text-muted-foreground sm:col-span-3">{tr("هذا النوع من الوحدات يُسجل فرديًا لتجنب تكرار المستحقات.","Record this unit individually to avoid duplicate payroll.")}</div> : <>
            <select aria-label={`${row.candidate.fullName} · ${tr("الحالة","Status")}`} className="h-10 rounded-lg border bg-background px-2 text-sm" value={row.status} disabled={saving} onChange={e=>patch(row.key,{status:e.target.value as BatchAttendanceRow["status"]})}><option value="">{tr("غير محدد","Not selected")}</option>{Object.entries(labels).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select>
            <Input aria-label={`${row.candidate.fullName} · ${tr("الوحدات","Units")}`} type="number" min="0" max="100" step="0.25" value={row.status==="absent"||row.status==="leave"?"0":row.units} disabled={saving||row.status==="absent"||row.status==="leave"} onChange={e=>patch(row.key,{units:e.target.value})}/>
            <Input aria-label={`${row.candidate.fullName} · ${tr("ملاحظة","Note")}`} placeholder={tr("ملاحظة","Note")} maxLength={500} disabled={saving} value={row.note} onChange={e=>patch(row.key,{note:e.target.value})}/>
          </>}
        </div>)}
      </section>)}
      <div className="flex flex-wrap items-center gap-3"><Button disabled={saving||parentBusy||!valid} type="button" onClick={()=>void submit()}>{tr("حفظ السجلات المحددة","Save selected records")} ({selected.length})</Button><span className="text-xs text-muted-foreground">{tr("تُحفظ الحالات المحددة فقط. راجع الوحدات قبل الاعتماد.","Only selected statuses are saved. Review units before confirming.")}</span></div>
    </>}
    {message&&<p role="status" className="text-sm">{message}</p>}
  </Card>;
}
