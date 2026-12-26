import { usePageWork } from "@/contexts/WebWork";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { CalendarDays, BookOpenCheck, Mic, Repeat, Star, Users, BookOpen, RefreshCw } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import HierarchyClassPicker from "@/components/HierarchyClassPicker";
import { fetchAttendanceScope, getTodayInputValue, type AttendanceScope } from "@/lib/attendance";
import { fetchMemorizationScope } from "@/lib/memorization";
import { getOfflineAttendanceScope } from "@/lib/attendance-offline";
import { getTeacherMemorizationScope } from "@/lib/teacher-offline";
import { selectSessionClass, sessionDateFromSearch, sessionHref, substituteChoicesForDate, substituteSessionHref } from "@/lib/teacher-session";

import { listMySubstitutions, type MySubstitution } from "@/lib/academic-substitution";
import { useAcademicLifecycleAvailability } from "@/hooks/useAcademicLifecycleAvailability";
import { useLocale } from "@/contexts/LocaleContext";

type Choice = AttendanceScope["classes"][number] & { attendance: boolean; learning: boolean };
const modules = [
  { path: "/attendance", title: "الحضور", icon: CalendarDays, type: "attendance" },
  { path: "/memorization/hifz", title: "حفظ الجديد", icon: BookOpenCheck, type: "learning" },
  { path: "/memorization/recitation", title: "التسميع الجديد", icon: Mic, type: "learning" },
  { path: "/memorization/revision", title: "المراجعة", icon: Repeat, type: "learning" },
  { path: "/memorization/assessment", title: "التقييمات", icon: Star, type: "learning" },
  { path: "/memorization/group", title: "الحفظ الجماعي", icon: Users, type: "learning" },
  { path: "/memorization/student-card", title: "البطاقة القرآنية", icon: BookOpen, type: "learning" },
] as const;

export default function TeacherSession() {
  const { user, school, activeRoleCodes, authorizationLoading, authorizationError } = useAuth();
  if (authorizationLoading || authorizationError || !user?.id || !school?.id || !activeRoleCodes?.includes("teacher")) {
    return <p role="alert" className="p-6 text-sm">هذه الصفحة مخصصة للمعلمين.</p>;
  }
  return <SessionContent key={JSON.stringify([user.id, school.id])} userId={user.id} schoolId={school.id}/>;
}

function SessionContent({userId, schoolId}: {userId: string; schoolId: string}) {
  const available = useAcademicLifecycleAvailability();
  const { locale } = useLocale();
  const tr = (ar: string, en: string) => locale === "ar" ? ar : en;
  const [grants, setGrants] = useState<MySubstitution[]>([]);
  const [grantError, setGrantError] = useState(false);
  const [choices, setChoices] = useState<Choice[]>([]);
  const [branches, setBranches] = useState<{id: string; name: string}[]>([]);
  const workPage=usePageWork();
  const resumeSession=workPage.get<string>("session")??"";
  const sessionSearch=window.location.search || resumeSession;
  const [branchId, setBranchId] = useState("");
  const [classId, setClassId] = useState("");
  const [date, setDate] = useState(() => sessionDateFromSearch(sessionSearch, getTodayInputValue()));
  useEffect(()=>{
    if(branchId && classId && !classId.startsWith("substitution:")) workPage.put("session", new URLSearchParams({branchId,classId,date:date}).toString());
  },[branchId,classId,date,workPage]);
  const [busy, setBusy] = useState(true);
  const [partial, setPartial] = useState(false);
  const [offline, setOffline] = useState(!navigator.onLine);
  const [revision, setRevision] = useState(0);
  const selectionRef = useRef<{branchId:string; classId:string} | null>(null);
  const choose = (branchId:string, classId:string) => {
    selectionRef.current = {branchId, classId};
    setBranchId(branchId); setClassId(classId);
  };

  useEffect(() => {
    const refresh = () => setRevision(n => n + 1);
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    return () => { window.removeEventListener("online", refresh); window.removeEventListener("offline", refresh); };
  }, []);
  useEffect(() => {
    let active = true;
    const local = !navigator.onLine;
    setOffline(local); setBusy(true); setPartial(false);
    void (async () => {
      const [a, m] = await Promise.allSettled([
        local ? getOfflineAttendanceScope(userId, schoolId).then(v => v?.scope ?? null) : fetchAttendanceScope(schoolId),
        local ? getTeacherMemorizationScope(userId, schoolId).then(v => v?.payload ?? null) : fetchMemorizationScope(schoolId),
      ]);
      if (!active) return;
      const attendance = a.status === "fulfilled" ? a.value : null;
      const learning = m.status === "fulfilled" ? m.value : null;
      const byClass = new Map<string, Choice>();
      for (const item of attendance?.classes ?? []) if (item.canManage) {
        byClass.set(item.id, { ...item, attendance: true, learning: false });
      }
      for (const item of learning?.classes ?? []) if (item.canManage) {
        const previous = byClass.get(item.id);
        if (previous && previous.branchId !== item.branchId) { byClass.delete(item.id); continue; }
        byClass.set(item.id, { ...item, attendance: Boolean(previous?.attendance), learning: true });
      }
      const next = [...byClass.values()];
      const byBranch = new Map([...(attendance?.branches ?? []), ...(learning?.branches ?? [])].map(b => [b.id, {id:b.id,name:b.name}]));
      setChoices(next);
      setBranches([...byBranch.values()].filter(b => next.some(c => c.branchId === b.id)));
      const previous = selectionRef.current;
      if (previous?.classId.startsWith("substitution:")) { setPartial(!attendance || !learning); setBusy(false); return; }
      const selection = previous ? next.find(c => c.id === previous.classId && c.branchId === previous.branchId) : selectSessionClass(next, sessionSearch);
      choose(selection?.branchId ?? "", selection?.id ?? "");
      setPartial(!attendance || !learning);
      setBusy(false);
    })().catch(() => { if (active) {setChoices([]);setBranches([]);setPartial(true);setBusy(false);} });
    return () => { active = false; };
  }, [userId, schoolId, revision]);

  useEffect(() => {
    let live = true;
    let pending = false;
    const load = async () => {
      if (!available || !navigator.onLine) { if (live) { setGrants([]); setGrantError(false); } return; }
      if (pending) return;
      pending = true;
      try {
        const next = await listMySubstitutions(schoolId);
        if (live && navigator.onLine) { setGrants(next); setGrantError(false); }
      } catch {
        if (live) { setGrants([]); setGrantError(true); }
      } finally { pending = false; }
    };
    void load();
    const timer = window.setInterval(() => void load(), 15_000);
    window.addEventListener("focus", load);
    return () => { live = false; window.clearInterval(timer); window.removeEventListener("focus", load); };
  }, [available, schoolId, userId, offline, revision]);
  const grantChoices = useMemo(() => available && !offline ? substituteChoicesForDate(grants, date) : [], [available, offline, grants, date]);
  const allChoices = [...choices, ...grantChoices.map(({ id, grant }) => ({
    id, branchId: grant.branchId, name: `${grant.className} · ${tr("استخلاف", "Substitution")}`, scheduleLabel: null,
    canManage: false, attendance: false, learning: false,
    hierarchy: {categoryId:"substitution",categoryName:tr("حلقات الاستخلاف","Substitute classes"),duwamId:"substitution",duwamName:tr("الحصص المستخلفة","Substitute sessions")},
  }))];
  const allBranches = [...branches];
  for (const { grant } of grantChoices) {
    if (!allBranches.some(b => b.id === grant.branchId)) {
      allBranches.push({ id: grant.branchId, name: `${tr("فرع الاستخلاف", "Substitution branch")} · ${grant.className}` });
    }
  }
  useEffect(() => {
    if (busy) return;
    if (classId.startsWith("substitution:") && !grantChoices.some(c => c.id === classId && c.grant.branchId === branchId)) {
      choose("", "");
    } else if (!classId && !branchId && !new URLSearchParams(sessionSearch).has("session") && allChoices.length) {
      choose(allChoices[0].branchId, allChoices[0].id);
    }
  }, [classId, branchId, busy, grantChoices, choices]);
  const selectedGrant = grantChoices.find(c => c.id === classId && c.grant.branchId === branchId)?.grant;
  const selected = choices.find(c => c.id === classId && c.branchId === branchId);
  return <main className="mx-auto max-w-5xl space-y-4 p-4 pb-24 md:p-6">
    <header className="rounded-2xl bg-[#0B4738] p-5 text-white">
      <h1 className="text-2xl font-bold">مركز قيادة الحصة</h1>
      <p className="mt-2 text-sm leading-6">اختر الحلقة والتاريخ مرة واحدة ثم انتقل بين وحدات الحصة دون إعادة اختيارها.</p>
    </header>
    {offline && <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">تُعرض صلاحيات وبيانات محفوظة محليًا؛ يعاد التحقق منها عند الاتصال.</p>}
    {grantError && <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{tr("تعذر تحميل حلقات الاستخلاف. حدّث الصفحة.", "Substitute classes could not be loaded. Refresh the page.")}</p>}
    {partial && <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">تعذر تحميل إحدى الوحدات أو كلتيهما. لا تُفتح إلا الوحدات التي أمكن تحديد نطاقها.</p>}
    <section className="rounded-xl border bg-white p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-bold">نطاق الحصة</h2>
        <button type="button" disabled={busy} onClick={()=>setRevision(n=>n+1)} className="inline-flex min-h-10 items-center gap-2 rounded-lg border px-3 text-sm"><RefreshCw size={16}/>تحديث</button>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <label className="space-y-1 text-sm font-semibold"><span>التاريخ</span><input type="date" value={date} onChange={e=>setDate(e.target.value)} className="h-11 w-full rounded-lg border px-2"/></label>
        {!busy && allChoices.length>0 && <>
          <label className="space-y-1 text-sm font-semibold"><span>الفرع</span><select value={branchId} onChange={e=>{const b=e.target.value;choose(b,allChoices.find(c=>c.branchId===b)?.id??"");}} className="h-11 w-full rounded-lg border px-2"><option value="">اختر الفرع</option>{allBranches.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
          {branchId && allBranches.some(b=>b.id===branchId) && <HierarchyClassPicker classes={allChoices.filter(c=>c.branchId===branchId)} value={classId} onChange={id=>choose(branchId,id)}/>}
        </>}
      </div>
      {busy ? <p className="py-5 text-sm" role="status">جارٍ تحميل الحلقات...</p> : allChoices.length === 0 ? <p className="py-5 text-sm">لا توجد حلقات متاحة للتسجيل ضمن النطاق المحمّل.</p> : null}
    </section>
    {selectedGrant ? <section className="space-y-3 rounded-xl border bg-white p-4">
      <h2 className="font-bold">{tr("الحلقة المستخلفة", "Substitute class")} — {selectedGrant.className}</h2>
      <p className="text-sm text-muted-foreground">{[selectedGrant.allowAttendance && tr("الحضور", "Attendance"), selectedGrant.allowMemorization && tr("الحفظ والمراجعة", "Memorization and revision")].filter(Boolean).join(" · ")}</p>
      {selectedGrant.active && !offline && !busy ? <Link href={substituteSessionHref(selectedGrant.id)} className="inline-block rounded-lg bg-[#0B4738] px-4 py-3 text-sm font-semibold text-white">{tr("فتح الحصة المستخلفة", "Open substitute session")}</Link> : <p className="text-sm text-amber-900">{tr("صلاحية الاستخلاف غير نشطة حاليًا.", "Substitution access is not active right now.")}</p>}
    </section> : <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {modules.map(({path,title,icon:Icon,type},i)=>{
        const allowed = !busy && Boolean(date && selected && selected[type]);
        return <article key={path} className="rounded-xl border bg-white p-4">
          <div className="flex items-center gap-3"><span className="rounded-lg bg-emerald-50 p-2 text-emerald-800"><Icon size={20}/></span><h2 className="font-bold">{i+1}. {title}</h2></div>
          {allowed && selected ? <Link href={sessionHref(path,selected.branchId,selected.id,date)} className="mt-3 block rounded-lg bg-[#0B4738] p-2 text-center text-sm font-semibold text-white">فتح الوحدة</Link> : <p className="mt-3 text-sm text-gray-500">غير متاحة في النطاق الحالي</p>}
        </article>;
      })}
    </section>}
    <Link href="/offline" className="inline-block rounded-lg border bg-white px-4 py-3 text-sm font-semibold">البيانات المحفوظة دون اتصال</Link>
    <p className="text-xs text-gray-500">هذه الواجهة تنظم الوصول إلى الوحدات الحالية؛ لا تؤكد اكتمال تسجيل الحصة أو وصول المسودات إلى الخادم.</p>
  </main>;
}
