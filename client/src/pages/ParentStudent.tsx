import { useWorkState } from "@/contexts/WebWork";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatCurrency } from "@/lib/currency";
import MushafPreviewButton from "@/components/MushafPreviewButton";
import { StudentAlertSummary } from "@/components/StudentAlertSummary";
import {
  AlertTriangle,
  ArrowRight,
  BookOpenCheck,
  CalendarCheck2,
  CheckCircle2,
  CircleDollarSign,
  Clock3,
  ReceiptText,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { useLocation, useRoute } from "wouter";
import { navigationTabPath } from "@/lib/navigation-history";
import {loadGuardianModule,type ModuleStatus} from "@/lib/guardian-module-load";
import { Button } from "@/components/ui/button";
import { useParentNavigation, type ParentSection } from "@/components/ParentNavigationContext";
import { QURAN_SURAHS, MEMORIZATION_RATING_OPTIONS, getMemorizationRatingColor, getMemorizationRatingLabel, normalizeMemorizationRating } from "@/lib/memorization";
import { getQuranDivisionsForRange } from "@/lib/quran-divisions";
import {
  fetchParentStudentAcademic,
  fetchParentArchivePage,
  fetchParentSchoolTrack,
  fetchParentStudentFinance,
  fetchParentStudentLearningFollowUp,
  listMyGuardianStudents,
  type ParentStudent,
  type ParentStudentAcademicData,
  type ParentStudentFinanceData,
  type ParentSchoolTrack,
  type ParentAttendanceRecord,
  type ParentMemorizationRecord,
  PARENT_ARCHIVE_PAGE_SIZE,
  type ParentLearningFollowUp,
} from "@/lib/parent-portal";

function formatDate(value: string | null): string {
  if (!value) return "—";
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? "—"
    : new Intl.DateTimeFormat("ar-DZ-u-nu-latn", { dateStyle: "medium" }).format(date);
}

function attendanceLabel(status: string): string {
  return (
    {
      present: "حاضر",
      absent: "غائب",
      late: "متأخر",
      excused_absence: "غياب بعذر",
    }[status] ?? status
  );
}

function attendanceTone(status: string): string {
  return (
    {
      present: "bg-[#E8F3EC] text-[#17663B]",
      absent: "bg-[#FDECEC] text-[#B83A3A]",
      late: "bg-[#FFF4DE] text-[#A76009]",
      excused_absence: "bg-[#EAF3FA] text-[#256D95]",
    }[status] ?? "bg-[#F1F4F2] text-[#607368]"
  );
}

function sessionLabel(value: string): string {
  return (
    {
      new_memorization: "التسميع الجديد",
      new_hifz: "حفظ الجديد",
      near_revision: "مراجعة قريبة",
      distant_revision: "مراجعة بعيدة",
      assessment: "تقييم",
    }[value] ?? value
  );
}

type ParentQuranGroupBy = "surah" | "juz" | "hizb" | "session";

function ParentQuranProgress({ records, mode }: { records: ParentMemorizationRecord[]; mode: "summary" | "map" }) {
  const [groupBy, setGroupBy] = useWorkState<ParentQuranGroupBy>("groupBy", "surah");
  const [selectedUnit, setSelectedUnit] = useWorkState<{ unit: "juz" | "hizb"; number: number } | null>("selectedUnit", null);
  const unitDetailsRef = useRef<HTMLElement>(null);
  useEffect(() => { if (selectedUnit) unitDetailsRef.current?.scrollIntoView?.({ block: "nearest" }); }, [selectedUnit]);
  const analysis = useMemo(() => {
    const latestMemorized = new Map<string, string>();
    const latestReviewed = new Map<string, string>();
    const weakDates = new Map<string, Set<string>>();
    const recoveredDates = new Map<string, string>();
    for (const record of records) {
      const isNew = record.sessionType === "new_memorization" || record.sessionType === "new_hifz";
      if (isNew && record.recitationResult === "memorized") {
        for (let ayah = record.ayahStart; ayah <= record.ayahEnd; ayah += 1) {
          const key = `${record.surahNumber}:${ayah}`;
          const previous = latestMemorized.get(key);
          if (!previous || record.date > previous) latestMemorized.set(key, record.date);
        }
      }
      if ((record.sessionType === "near_revision" || record.sessionType === "distant_revision") && record.recitationResult === "revised") {
        for (let ayah = record.ayahStart; ayah <= record.ayahEnd; ayah += 1) {
          const key = `${record.surahNumber}:${ayah}`;
          const previous = latestReviewed.get(key);
          if (!previous || record.date > previous) latestReviewed.set(key, record.date);
        }
      }
      if (record.rating >= 4 && record.rating <= 5 && (record.recitationResult === "memorized" || record.recitationResult === "revised")) {
        for (let ayah = record.ayahStart; ayah <= record.ayahEnd; ayah += 1) {
          const key = `${record.surahNumber}:${ayah}`;
          if (record.date > (recoveredDates.get(key) ?? "")) recoveredDates.set(key, record.date);
        }
      }
      if (record.rating >= 1 && record.rating <= 3) {
        for (let ayah = record.ayahStart; ayah <= record.ayahEnd; ayah += 1) {
          const key = `${record.surahNumber}:${ayah}`;
          const dates = weakDates.get(key) ?? new Set<string>();
          dates.add(record.date);
          weakDates.set(key, dates);
        }
      }
    }
    const today = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate());
    const toDay = (value: string) => {
      const [year, month, day] = value.split("-").map(Number);
      return Date.UTC(year, month - 1, day);
    };
    const due = new Set<string>();
    for (const [key, memorizedDate] of latestMemorized) {
      const reviewedDate = latestReviewed.get(key);
      const lastEvidence = reviewedDate && reviewedDate > memorizedDate ? reviewedDate : memorizedDate;
      if (today - toDay(lastEvidence) >= 14 * 24 * 60 * 60 * 1000) due.add(key);
    }
    const weak = new Set([...weakDates].filter(([key, dates]) => [...dates].filter(date => date >= (recoveredDates.get(key) ?? "")).length >= 2).map(([key]) => key));
    return { memorizedAyat: latestMemorized.size, due, weak };
  }, [records]);

  const groups = useMemo(() => {
    const grouped = new Map<string, { label: string; sessions: number; newCount: number; reviewCount: number; errors: number; latest: string }>();
    for (const record of records) {
      const keys: Array<{ key: string; label: string }> = groupBy === "session"
        ? [{ key: record.sessionType, label: sessionLabel(record.sessionType) }]
        : groupBy === "surah"
          ? [{ key: String(record.surahNumber), label: `سورة ${surahName(record.surahNumber)}` }]
          : getQuranDivisionsForRange(groupBy, record.surahNumber, record.ayahStart, record.ayahEnd)
              .map(number => ({ key: String(number), label: `${groupBy === "juz" ? "الجزء" : "الحزب"} ${number}` }));
      for (const item of keys) {
        const group = grouped.get(item.key) ?? { label: item.label, sessions: 0, newCount: 0, reviewCount: 0, errors: 0, latest: "" };
        group.sessions += 1;
        if (record.sessionType === "new_memorization" || record.sessionType === "new_hifz") group.newCount += 1;
        if (record.sessionType === "near_revision" || record.sessionType === "distant_revision") group.reviewCount += 1;
        group.errors += record.errorsCount;
        if (record.date > group.latest) group.latest = record.date;
        grouped.set(item.key, group);
      }
    }
    return [...grouped.values()].sort((a, b) => b.latest.localeCompare(a.latest)).slice(0, 8);
  }, [records, groupBy]);

  const alertRanges = useMemo(() => {
    const formatRanges = (keys: Set<string>) => {
      const bySurah = new Map<number, number[]>();
      for (const key of keys) {
        const [surahText, ayahText] = key.split(":");
        const surahNumber = Number(surahText);
        const values = bySurah.get(surahNumber) ?? [];
        values.push(Number(ayahText));
        bySurah.set(surahNumber, values);
      }
      return [...bySurah].map(([surahNumber, ayat]) => {
        const sorted = [...ayat].sort((a, b) => a - b);
        const ranges: string[] = [];
        let first = sorted[0], last = first;
        for (const ayah of sorted.slice(1)) {
          if (ayah === last + 1) { last = ayah; continue; }
          ranges.push(first === last ? String(first) : `${first}–${last}`);
          first = last = ayah;
        }
        ranges.push(first === last ? String(first) : `${first}–${last}`);
        return `سورة ${surahName(surahNumber)} · الآيات ${ranges.join("، ")}`;
      });
    };
    return { due: formatRanges(analysis.due), weak: formatRanges(analysis.weak) };
  }, [analysis]);

  const completedReviews = records.filter(record =>
    (record.sessionType === "near_revision" || record.sessionType === "distant_revision") && record.recitationResult === "revised"
  ).length;
  const rated = records.filter(record => record.rating >= 1 && record.rating <= 5);
  const average = rated.length ? rated.reduce((sum, record) => sum + record.rating, 0) / rated.length : null;

  return (
    <section className="space-y-4 rounded-2xl border border-[#D8E5DB] bg-[#F8FBF8] p-4 sm:p-5">
      {mode === "summary" && <>
      <div>
        <h2 className="flex items-center gap-2 text-lg font-bold text-[#173B2D]"><BookOpenCheck size={20} className="text-[#17663B]" /> ملخص ذكي لمسار الحفظ والمراجعة</h2>
        <p className="mt-1 text-xs leading-6 text-[#607368]">قراءة إرشادية مبنية على آخر {records.length} سجل متابعة متاح، وليست حكمًا نهائيًا على مستوى الحفظ.</p>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="آيات استظهرها حسب السجلات" value={analysis.memorizedAyat} />
        <Stat label="مراجعات ناجحة مسجلة" value={completedReviews} />
        <Stat label="مواضع تستحق المراجعة" value={analysis.due.size} />
        <Stat label="متوسط التقييم" value={average === null ? "—" : `${average.toFixed(1)}/5`} />
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <article className="rounded-xl border border-amber-200 bg-amber-50 p-3">
          <h3 className="font-bold text-amber-900">مراجعة يُستحسن تجديدها</h3>
          <p className="mt-1 text-xs leading-5 text-amber-800">مواضع مرّ عليها 14 يومًا أو أكثر دون تسجيل مراجعة ناجحة أحدث.</p>
          {alertRanges.due.length ? <ul className="mt-2 space-y-1 text-sm text-amber-950">{alertRanges.due.slice(0, 5).map(item => <li key={item}>• {item}</li>)}</ul> : <p className="mt-2 text-sm text-amber-900">لا توجد مواضع مستحقة وفق السجلات المتاحة.</p>}
        </article>
        <article className="rounded-xl border border-red-200 bg-red-50 p-3">
          <h3 className="font-bold text-red-900">مواضع تكرر فيها ضعف التقييم</h3>
          <p className="mt-1 text-xs leading-5 text-red-800">تظهر هنا المواضع التي سجلت تقييمًا منخفضًا (1 إلى 3) في يومين مختلفين على الأقل.</p>
          {alertRanges.weak.length ? <ul className="mt-2 space-y-1 text-sm text-red-950">{alertRanges.weak.slice(0, 5).map(item => <li key={item}>• {item}</li>)}</ul> : <p className="mt-2 text-sm text-red-900">لا يوجد ضعف متكرر مثبت في السجلات المتاحة.</p>}
        </article>
      </div>
      </>}
      {mode === "map" && <div className="space-y-3">
        <h2 className="text-lg font-bold text-[#173B2D]">خريطة التقييم القرآني</h2>
        <p className="text-xs text-[#718279]">ألوان السجلات المتاحة فقط، وليست تقييمًا لكل آيات الجزء أو الحزب.</p>
        <div className="flex flex-wrap gap-2">{MEMORIZATION_RATING_OPTIONS.map(option => <span key={option.value} className="inline-flex items-center gap-1 text-xs"><span className="size-3 rounded" style={{backgroundColor:getMemorizationRatingColor(option.value)}} />{option.label}</span>)}</div>
        {(["juz","hizb"] as const).map(unit => <div key={unit} className="space-y-2">
          <h4 className="text-sm font-semibold">{unit === "juz" ? "الأجزاء" : "الأحزاب"}</h4>
          <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-10">
            {Array.from({length:unit === "juz" ? 30 : 60},(_,index) => {
              const number = index+1;
              const latest = records.filter(r => r.rating >= 1 && r.rating <= 5 && getQuranDivisionsForRange(unit,r.surahNumber,r.ayahStart,r.ayahEnd).includes(number)).sort((a,b)=>b.date.localeCompare(a.date))[0];
              const active = selectedUnit?.unit === unit && selectedUnit.number === number;
              return <button key={number} type="button" aria-pressed={active} aria-label={`${unit === "juz" ? "الجزء" : "الحزب"} ${number}، ${latest ? memorizationGradeLabel(latest.rating) : "غير محدد"}`}
                onClick={() => setSelectedUnit(active ? null : {unit, number})}
                className={`min-h-11 min-w-0 rounded-lg border-b-4 bg-white px-1 py-2 text-center text-sm font-bold ${active ? "ring-2 ring-emerald-700" : "border"}`}
                style={{borderBottomColor:getMemorizationRatingColor(latest?.rating ?? 0)}}>{number}</button>;
            })}
          </div>
          {selectedUnit?.unit === unit && (() => {
            const latest = records.filter(r => r.rating >= 1 && r.rating <= 5 && getQuranDivisionsForRange(unit,r.surahNumber,r.ayahStart,r.ayahEnd).includes(selectedUnit.number)).sort((a,b)=>b.date.localeCompare(a.date))[0];
            return <article ref={unitDetailsRef} className="min-w-0 scroll-mt-20 space-y-2 rounded-xl border bg-white p-3" aria-live="polite">
              <div className="flex flex-wrap items-center justify-between gap-2"><h5 className="text-sm font-bold">{unit === "juz" ? "الجزء" : "الحزب"} {selectedUnit.number}</h5><button type="button" onClick={() => setSelectedUnit(null)} className="rounded-lg border px-3 py-1 text-xs">إغلاق</button></div>
              <p className="text-sm">{latest ? memorizationGradeLabel(latest.rating) : "لا يوجد تقييم مسجل"}</p>
              {latest && <><p className="break-words text-sm">سورة {surahName(latest.surahNumber)} · الآيات {latest.ayahStart}–{latest.ayahEnd}</p>{latest.focusWords && <p className="break-words text-sm">{latest.focusWords}</p>}<MushafPreviewButton surahNumber={latest.surahNumber} surahName={surahName(latest.surahNumber)} ayahStart={latest.ayahStart} ayahEnd={latest.ayahEnd} rating={latest.rating} notes={latest.focusWords ?? undefined}/></>}
            </article>;
          })()}
        </div>)}
      </div>}
      {mode === "summary" && <div className="space-y-2">
        <h3 className="font-bold text-[#173B2D]">مقاطع مسجلة تحتاج إلى متابعة</h3>
        {records.filter(r => (r.rating >= 1 && r.rating <= 3) || Boolean(r.focusWords)).sort((a,b) => a.rating - b.rating || b.date.localeCompare(a.date)).map(r => (
          <article key={r.id} className="rounded-xl border bg-white p-3">
            <p className="font-semibold">سورة {surahName(r.surahNumber)} · الآيات {r.ayahStart}–{r.ayahEnd}</p>
            <p className="text-sm">{memorizationGradeLabel(r.rating)} · {formatDate(r.date)}</p>
            {r.focusWords && <p className="text-sm">مواضع التركيز: {r.focusWords}</p>}
            <MushafPreviewButton surahNumber={r.surahNumber} surahName={surahName(r.surahNumber)} ayahStart={r.ayahStart} ayahEnd={r.ayahEnd} rating={r.rating} notes={r.focusWords ?? undefined} />
          </article>
        ))}
        <p className="text-xs text-[#718279]">هذه قائمة بالسجلات التاريخية المتاحة، وليست تشخيصًا حاليًا لكل مقطع.</p>
      </div>}
      {mode === "map" && <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold text-[#173B2D]">تفصيل المسار حسب الوحدة</h3>
        <select aria-label="تجميع المسار القرآني" value={groupBy} onChange={event => setGroupBy(event.target.value as ParentQuranGroupBy)} className="rounded-lg border border-[#C8D8CE] bg-white px-3 py-2 text-sm text-[#244E3B]">
          <option value="surah">حسب السورة</option>
          <option value="juz">حسب الجزء</option>
          <option value="hizb">حسب الحزب</option>
          <option value="session">حسب نوع الجلسة</option>
        </select>
      </div>
      {groups.length ? (
        <div className="overflow-x-auto rounded-xl border border-[#DCE7DF] bg-white">
          <table className="w-full min-w-[520px] text-right text-sm">
            <thead className="bg-[#EDF4EF] text-xs text-[#52675C]"><tr><th className="p-3">النطاق</th><th className="p-3">الجلسات</th><th className="p-3">حفظ جديد</th><th className="p-3">مراجعة</th><th className="p-3">الأخطاء</th><th className="p-3">آخر نشاط</th></tr></thead>
            <tbody className="divide-y divide-[#E7EEE9]">{groups.map(group => <tr key={group.label}><td className="p-3 font-semibold text-[#173B2D]">{group.label}</td><td className="p-3">{group.sessions}</td><td className="p-3">{group.newCount}</td><td className="p-3">{group.reviewCount}</td><td className="p-3">{group.errors}</td><td className="p-3 whitespace-nowrap">{formatDate(group.latest)}</td></tr>)}</tbody>
          </table>
        </div>
      ) : <p className="rounded-xl bg-white p-4 text-center text-sm text-[#718279]">لا توجد بيانات كافية لبناء تفصيل المسار بعد.</p>}
      </>}
      <p className="text-xs leading-5 text-[#718279]">تعتمد المؤشرات على النتائج المسجلة فقط: لا تُحتسب الآية مستظهرة إلا عند وجود نتيجة «استظهر»، ولا يُعد الموضع ضعيفًا بسبب تقييم منفرد.</p>
    </section>
  );
}

function recitationResultLabel(value: string | null): string {
  return ({ memorized: "استظهر", not_memorized: "لم يستظهر", revised: "راجع", not_revised: "لم يراجع" }[value ?? ""] ?? "غير مسجل");
}

function memorizationGradeLabel(value: number): string {
  return getMemorizationRatingLabel(value);
}

function surahName(number: number): string {
  return QURAN_SURAHS.find(surah => surah.number === number)?.name ?? `سورة ${number}`;
}

function chargeTypeLabel(value: string): string {
  return (
    {
      fee: "رسوم",
      registration: "تسجيل",
      materials: "لوازم",
      transport: "نقل",
      other: "أخرى",
    }[value] ?? value
  );
}

function chargeStatusLabel(value: string): string {
  return (
    {
      pending: "مستحق",
      partially_paid: "مدفوع جزئيًا",
      paid: "مدفوع",
      waived: "معفى",
      cancelled: "ملغى",
    }[value] ?? value
  );
}

function chargeStatusTone(value: string): string {
  return (
    {
      pending: "bg-[#FFF4DE] text-[#A76009]",
      partially_paid: "bg-[#EAF3FA] text-[#256D95]",
      paid: "bg-[#E8F3EC] text-[#17663B]",
      waived: "bg-[#EEF2F0] text-[#55685E]",
      cancelled: "bg-[#FDECEC] text-[#B83A3A]",
    }[value] ?? "bg-[#F1F4F2] text-[#607368]"
  );
}

function paymentMethodLabel(value: string): string {
  return (
    {
      cash: "نقدًا",
      bank_transfer: "تحويل بنكي",
      postal: "تحويل بريدي",
      cheque: "صك",
      other: "طريقة أخرى",
    }[value] ?? value
  );
}

function paymentStatusLabel(value: string): string {
  return value === "reversed" ? "معكوس" : "مكتمل";
}

function Stat({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="rounded-2xl border border-[#DCE7DF] bg-white p-4 shadow-sm">
      <p className="text-xs text-[#6A7B72]">{label}</p>
      <p className="mt-1 text-2xl font-bold text-[#173B2D]">{value}</p>
      {hint && <p className="mt-1 text-xs text-[#819087]">{hint}</p>}
    </div>
  );
}

const RECORD_SECTIONS: Partial<Record<ParentSection, string>> = {
  hifz: "حفظ الجديد",
  recitation: "التسميع الجديد",
  revision: "المراجعة",
  assessment: "التقييمات",
};

export function parentRecordSection(sessionType: string): ParentSection {
  if (sessionType === "new_hifz") return "hifz";
  if (sessionType === "new_memorization") return "recitation";
  if (sessionType === "near_revision" || sessionType === "distant_revision") return "revision";
  return "assessment";
}

type GuardianModule="academic"|"finance"|"learning"|"track";
const initialModules:Record<GuardianModule,ModuleStatus>={academic:"loading",finance:"loading",learning:"loading",track:"loading"};
function ModuleNotice({status,retry}:{status:ModuleStatus;retry:()=>void}){
 return status==="loading"?<p role="status" className="rounded-xl border bg-white p-4 text-sm text-muted-foreground">جارٍ التحميل...</p>:<section role="alert" className="rounded-xl border border-red-200 bg-white p-4 text-sm text-red-700">تعذر جلب البيانات حاليًا. لم يتم عرض أي بيانات بديلة. <Button type="button" variant="outline" onClick={retry}>إعادة المحاولة</Button></section>;
}
export default function ParentStudent() {
  const [, params] = useRoute("/parent/students/:studentId");
  const [, setLocation] = useLocation();
  const studentId = params?.studentId ?? "";
  const { section: tab, setSection } = useParentNavigation();
  const recordSectionTitle = RECORD_SECTIONS[tab];
  const [day, setDay] = useWorkState("day", () => { const parts = new Intl.DateTimeFormat("en", { timeZone: "Africa/Algiers", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date()); const part = (type: string) => parts.find(p => p.type === type)?.value ?? ""; return `${part("year")}-${part("month")}-${part("day")}`; });
  const [from, setFrom] = useWorkState("from", "");
  const [to, setTo] = useWorkState("to", "");
  const [unit, setUnit] = useWorkState<"surah" | "juz" | "hizb">("unit", "surah");
  const [unitNumber, setUnitNumber] = useWorkState("unitNumber", "");
  const requestVersion = useRef(0);
  const [children, setChildren] = useState<ParentStudent[]>([]);
  const [sessionFilter, setSessionFilter] = useWorkState("sessionFilter", "");
  const [attendanceFilter, setAttendanceFilter] = useWorkState("attendanceFilter", "");
  const [attendanceMonth, setAttendanceMonth] = useWorkState("attendanceMonth", "");
  const [ratingFilter, setRatingFilter] = useWorkState("ratingFilter", "");
  const [student, setStudent] = useState<ParentStudent | null>(null);
  const [data, setData] = useState<ParentStudentAcademicData | null>(null);
  const [finance, setFinance] = useState<ParentStudentFinanceData | null>(null);
  const [learning, setLearning] = useState<ParentLearningFollowUp | null>(null);
  const [schoolTrack, setSchoolTrack] = useState<ParentSchoolTrack | null>(null);
  const [modules,setModules]=useState(initialModules);
  const [archiveMore, setArchiveMore] = useState({ attendance: false, memorization: false });
  const [archiveBusy, setArchiveBusy] = useState<"attendance" | "memorization" | null>(null);
  const [archiveError, setArchiveError] = useState("");
  const [state, setState] = useState<"loading" | "ready" | "missing" | "error">("loading");

  useEffect(() => {
    setFrom(""); setTo(""); setUnit("surah"); setUnitNumber(""); setSessionFilter(""); setRatingFilter("");
    setAttendanceFilter(""); setAttendanceMonth("");
    setArchiveError("");
  }, [studentId]);

  const loadModules=useCallback((currentStudent:ParentStudent,version:number,only?:GuardianModule)=>{
    const isCurrent=()=>version===requestVersion.current;
    const run=<T,>(key:GuardianModule,fetchData:()=>Promise<T>,accept:(value:T)=>void)=>{
      if(only&&only!==key)return;
      void loadGuardianModule(fetchData,isCurrent,accept,status=>setModules(current=>({...current,[key]:status})));
    };
    const {schoolId,studentId:childId}=currentStudent;
    run("academic",()=>fetchParentStudentAcademic(schoolId,childId,undefined,{attendance:PARENT_ARCHIVE_PAGE_SIZE,memorization:PARENT_ARCHIVE_PAGE_SIZE,archive:true}),academic=>{
      setData(academic);
      setArchiveMore({attendance:academic.attendanceRecords.length===PARENT_ARCHIVE_PAGE_SIZE,memorization:academic.memorizationRecords.length===PARENT_ARCHIVE_PAGE_SIZE});
      setArchiveError("");
    });
    run("finance",()=>fetchParentStudentFinance(schoolId,childId),setFinance);
    run("learning",()=>fetchParentStudentLearningFollowUp(schoolId,childId),setLearning);
    run("track",()=>fetchParentSchoolTrack(schoolId,childId),setSchoolTrack);
  },[]);
  const load = useCallback(async () => {
    const version = ++requestVersion.current;
    if (!studentId) {setState("missing");return;}
    setState("loading");
    setStudent(null);setData(null);setFinance(null);setLearning(null);setSchoolTrack(null);
    setModules(initialModules);setArchiveMore({attendance:false,memorization:false});setArchiveBusy(null);
    try {
      const students = await listMyGuardianStudents();
      if (version !== requestVersion.current) return;
      setChildren(students);
      const currentStudent = students.find(item => item.studentId === studentId) ?? null;
      if (!currentStudent) {setState("missing");return;}
      setStudent(currentStudent);
      setState("ready");
      loadModules(currentStudent,version);
    } catch {
      if (version === requestVersion.current) setState("error");
    }
  }, [studentId,loadModules]);
  const retryModule=(key:GuardianModule)=>{
    if(student?.studentId===studentId)loadModules(student,requestVersion.current,key);
  };

  useEffect(() => {
    void load();
    return () => { requestVersion.current += 1; };
  }, [load]);

  const loadMore = async (kind: "attendance" | "memorization") => {
    if (!student || !data || archiveBusy) return;
    const records = kind === "attendance" ? data.attendanceRecords : data.memorizationRecords;
    const last = records[records.length - 1];
    if (!last) return;
    const version = requestVersion.current;
    setArchiveBusy(kind);
    setArchiveError("");
    try {
      const page = await fetchParentArchivePage(kind, student.schoolId, student.studentId, { date: last.date, id: last.id });
      if (version !== requestVersion.current) return;
      setData(current => {
        if (!current) return current;
        if (kind === "attendance") {
          const known = new Set(current.attendanceRecords.map(record => record.id));
          return { ...current, attendanceRecords: [...current.attendanceRecords, ...(page as ParentAttendanceRecord[]).filter(record => !known.has(record.id))] };
        }
        const known = new Set(current.memorizationRecords.map(record => record.id));
        return { ...current, memorizationRecords: [...current.memorizationRecords, ...(page as ParentMemorizationRecord[]).filter(record => !known.has(record.id))] };
      });
      setArchiveMore(current => ({ ...current, [kind]: page.length === PARENT_ARCHIVE_PAGE_SIZE }));
    } catch {
      if (version === requestVersion.current) setArchiveError("تعذر تحميل بقية الأرشيف. حاول مرة أخرى.");
    } finally {
      if (version === requestVersion.current) setArchiveBusy(null);
    }
  };

  const attendanceRate = useMemo(() => {
    if (!data || data.attendanceSummary.totalRecords === 0) return 0;
    return Math.round(
      ((data.attendanceSummary.presentCount + data.attendanceSummary.lateCount) /
        data.attendanceSummary.totalRecords) *
        100
    );
  }, [data]);

  if (state === "loading" || (state === "ready" && student?.studentId !== studentId)) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center" role="status">
        <span className="size-6 animate-spin rounded-full border-2 border-[#17663B]/30 border-t-[#17663B]" />
      </div>
    );
  }

  if (state === "missing") {
    return (
      <section className="rounded-2xl border border-amber-200 bg-white p-7 text-center shadow-sm">
        <XCircle className="mx-auto text-amber-700" size={38} />
        <h1 className="mt-3 text-xl font-bold text-[#173B2D]">الطالب غير متاح</h1>
        <p className="mt-2 text-sm text-[#607368]">لا توجد علاقة ولي أمر نشطة تسمح بعرض هذا الطالب.</p>
        <Button type="button" onClick={() => setLocation("/parent")} className="mt-5 bg-[#0B4738] text-white">
          العودة إلى أبنائي
        </Button>
      </section>
    );
  }

  if (state === "error" || !student) {
    return (
      <section className="rounded-2xl border border-red-200 bg-white p-7 text-center shadow-sm">
        <h1 className="text-xl font-bold text-[#173B2D]">تعذر تحميل ملف الطالب</h1>
        <p className="mt-2 text-sm text-red-700">تعذر جلب بيانات الطالب حاليًا.</p>
        <Button type="button" onClick={() => void load()} className="mt-5 gap-2 bg-[#0B4738] text-white">
          <RefreshCw size={17} /> إعادة المحاولة
        </Button>
      </section>
    );
  }

  const sectionRecords = (data?.memorizationRecords ?? []).filter(r => parentRecordSection(r.sessionType) === tab);
  const ratedRecords = sectionRecords.filter(r => r.rating >= 1 && r.rating <= 5);
  const sectionAverage = ratedRecords.length ? ratedRecords.reduce((sum, r) => sum + r.rating, 0) / ratedRecords.length : null;
  const filteredRecords = sectionRecords.filter(r => (tab !== "revision" || !sessionFilter || r.sessionType === sessionFilter) && (!ratingFilter || normalizeMemorizationRating(r.rating) === Number(ratingFilter)) && (!from || r.date >= from) && (!to || r.date <= to) && (!unitNumber || (unit === "surah" ? r.surahNumber === Number(unitNumber) : getQuranDivisionsForRange(unit, r.surahNumber, r.ayahStart, r.ayahEnd).includes(Number(unitNumber)))));

  const filteredAttendance = (data?.attendanceRecords ?? []).filter(r => (!attendanceFilter || r.status === attendanceFilter) && (!attendanceMonth || r.date.startsWith(attendanceMonth + "-")));

  const academicSection=tab==="today"||tab==="attendance"||tab==="quran"||tab==="quran-map"||Boolean(recordSectionTitle);
  return (
    <div className="min-w-0 space-y-5">
      <header className="min-w-0 rounded-2xl border border-[#DCE7DF] bg-white p-3 sm:p-4">
        <Button
          type="button"
          variant="ghost"
          onClick={() => setLocation("/parent")}
          className="mb-3 gap-2 px-0 text-[#17663B] hover:bg-transparent"
        >
          <ArrowRight size={17} /> العودة إلى أبنائي
        </Button>
        <p className="text-sm font-medium text-[#8A6A2E]">{student.schoolName}</p>
        <h1 className="mt-1 break-words text-xl font-bold leading-snug text-[#173B2D] sm:text-2xl">
          {student.firstName} {student.lastName}
        </h1>
        <p className="mt-2 text-sm text-[#607368]">
          {student.branchName} · {student.className ?? "غير مسند إلى حلقة حاليًا"}
        </p>
        {children.length > 1 && <label className="mt-3 block text-sm">اختيار الابن <select className="block w-full rounded-lg border bg-white p-2 sm:w-auto" value={studentId} onChange={e => setLocation(navigationTabPath(`/parent/students/${encodeURIComponent(e.target.value)}`,"",tab))}>{children.map(child => <option key={`${child.schoolId}-${child.studentId}`} value={child.studentId}>{child.firstName} {child.lastName} · {child.schoolName}</option>)}</select></label>}
      </header>

      <div className="min-w-0 space-y-5">
      {academicSection && (!data || modules.academic!=="ready") && <ModuleNotice status={modules.academic} retry={()=>retryModule("academic")}/>}
      {data && modules.academic==="ready" && tab === "today" && <section className="space-y-4 rounded-2xl border border-[#DCE7DF] bg-white p-4">
        <h2 className="text-lg font-bold text-[#173B2D]">محصلة اليوم</h2>
        <label className="flex flex-wrap items-center gap-2 text-sm">تاريخ الحصة <input type="date" value={day} onChange={e => setDay(e.target.value)} className="rounded-lg border p-2" /></label>
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold">الحضور</h3><button type="button" className="text-xs font-bold text-[#17663B] underline" onClick={() => setSection("attendance")}>الحضور والانضباط</button></div>
        {data.attendanceRecords.filter(r => r.date === day).map(r => <p key={r.id} className={attendanceTone(r.status)}>{attendanceLabel(r.status)}</p>)}
        {!data.attendanceRecords.some(r => r.date === day) && <p className="text-sm text-[#607368]">لا يوجد تسجيل حضور لهذا التاريخ ضمن السجلات المتاحة.</p>}
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold">الحفظ والمراجعة والتكليفات</h3><button type="button" className="text-xs font-bold text-[#17663B] underline" onClick={() => setSection("quran")}>الملخص الذكي</button></div>
        {data.memorizationRecords.filter(r => r.date === day).map(r => <article key={r.id} className="rounded-xl border p-3">
          <p className="font-semibold">{sessionLabel(r.sessionType)} · سورة {surahName(r.surahNumber)} · {r.ayahStart}–{r.ayahEnd}</p>
          <p className="text-sm">{recitationResultLabel(r.recitationResult)} · {memorizationGradeLabel(r.rating)}</p>
          {r.focusWords && <p className="text-sm">مواضع التركيز: {r.focusWords}</p>}
          <MushafPreviewButton surahNumber={r.surahNumber} surahName={surahName(r.surahNumber)} ayahStart={r.ayahStart} ayahEnd={r.ayahEnd} rating={r.rating} notes={r.focusWords ?? undefined} />
          {r.nextAssignment && <p className="text-sm">التكليف القادم: {r.nextAssignment}</p>}
        </article>)}
        {!data.memorizationRecords.some(r => r.date === day) && <p className="text-sm text-[#607368]">لا توجد متابعة مسجلة لهذا التاريخ ضمن السجلات المتاحة.</p>}

      </section>}
      {data && modules.academic==="ready" && (tab === "quran" || tab === "quran-map") && <>
        {tab === "quran" && <StudentAlertSummary attendance={null} memorization={data.memorizationRecords} />}
        <ParentQuranProgress key={`${studentId}:${tab}`} records={data.memorizationRecords} mode={tab === "quran" ? "summary" : "map"} />
        {archiveMore.memorization && <Button type="button" variant="outline" disabled={archiveBusy !== null} onClick={() => void loadMore("memorization")}>{archiveBusy === "memorization" ? "جارٍ التحميل..." : "تحميل سجلات حفظ ومراجعة أقدم"}</Button>}
        {archiveError && <p role="alert" className="text-sm text-red-700">{archiveError}</p>}
      </>}

      {data && modules.academic==="ready" && tab === "attendance" && <section className="space-y-4">
        <div className="flex items-center gap-2">
          <CalendarCheck2 size={20} className="text-[#17663B]" />
          <h2 className="text-lg font-bold text-[#173B2D]">الحضور والانضباط</h2>
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="نسبة الحضور" value={`${attendanceRate}%`} hint="الحاضر والمتأخر من السجلات المسجلة" />
          <Stat label="حاضر" value={data.attendanceSummary.presentCount} />
          <Stat label="غائب" value={data.attendanceSummary.absentCount} />
          <Stat label="متأخر" value={data.attendanceSummary.lateCount} />
        </div>
        {learning && modules.learning==="ready"?<div className="grid grid-cols-2 gap-3">
          <Stat label="غياب آخر 30 يومًا" value={learning.attendance.absenceCount} />
          <Stat label="تأخر آخر 30 يومًا" value={learning.attendance.lateCount} />
        </div>:<ModuleNotice status={modules.learning} retry={()=>retryModule("learning")}/>}
        <StudentAlertSummary attendance={data.attendanceRecords} memorization={null} />
        <p className="text-xs text-[#718279]">
          آخر تسجيل حضور: {formatDate(data.attendanceSummary.lastSessionDate)} · غياب بعذر: {data.attendanceSummary.excusedAbsenceCount}
        </p>

        <div className="grid gap-2 rounded-xl border bg-white p-3 sm:grid-cols-2">
          <label className="text-sm">الشهر <input type="month" value={attendanceMonth} onChange={e => setAttendanceMonth(e.target.value)} className="block w-full rounded border p-2" /></label>
          <label className="text-sm">حالة الحضور <select className="block w-full rounded border p-2" value={attendanceFilter} onChange={e => setAttendanceFilter(e.target.value)}><option value="">الكل</option>{["present","absent","late","excused_absence"].map(status => <option key={status} value={status}>{attendanceLabel(status)}</option>)}</select></label>
          <p className="text-xs sm:col-span-2">المرشحات تشمل {data.attendanceRecords.length} سجلًا محملًا. حمّل المزيد للوصول إلى السجلات الأقدم.</p>
        </div>
        <div className="overflow-hidden rounded-2xl border border-[#DCE7DF] bg-white shadow-sm">
          {filteredAttendance.length === 0 ? (
            <p className="p-6 text-center text-sm text-[#718279]">لا توجد سجلات حضور بعد.</p>
          ) : (
            <div className="divide-y divide-[#E7EEE9]">
              {filteredAttendance.map(record => (
                <div key={record.id} className="flex items-center justify-between gap-3 p-4">
                  <div>
                    <p className="text-sm font-medium text-[#173B2D]">{formatDate(record.date)}</p>
                    {record.arrivalTime && (
                      <p className="mt-1 flex items-center gap-1 text-xs text-[#718279]">
                        <Clock3 size={13} /> وقت الوصول {record.arrivalTime.slice(0, 5)}
                      </p>
                    )}
                  </div>
                  <span className={`rounded-full px-3 py-1 text-xs font-semibold ${attendanceTone(record.status)}`}>
                    {attendanceLabel(record.status)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
        {archiveMore.attendance && <Button type="button" variant="outline" disabled={archiveBusy !== null} onClick={() => void loadMore("attendance")}>{archiveBusy === "attendance" ? "جارٍ التحميل..." : "تحميل سجلات حضور أقدم"}</Button>}
        {archiveError && tab === "attendance" && <p role="alert" className="text-sm text-red-700">{archiveError}</p>}
      </section>}

      {data && modules.academic==="ready" && recordSectionTitle && <section className="space-y-4">
        <div className="flex items-center gap-2">
          <BookOpenCheck size={20} className="text-[#17663B]" />
          <h2 className="text-lg font-bold text-[#173B2D]">{recordSectionTitle}</h2>
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="عدد المتابعات" value={sectionRecords.length} />
          <Stat
            label="متوسط التقييم"
            value={sectionAverage === null ? "—" : `${sectionAverage.toFixed(1)}/5`}
          />
          <Stat label="مجموع الأخطاء" value={sectionRecords.reduce((sum, r) => sum + r.errorsCount, 0)} />
          <Stat label="آخر متابعة" value={formatDate(sectionRecords.reduce((latest, r) => r.date > latest ? r.date : latest, "") || null)} />
        </div>

        <details className="rounded-xl border bg-white p-3"><summary className="cursor-pointer text-sm font-bold">تصفية السجلات</summary><div className="mt-3 grid gap-2 sm:grid-cols-2">
          <label className="text-sm">من تاريخ <input className="block w-full rounded border p-2" type="date" value={from} onChange={e => setFrom(e.target.value)} /></label>
          <label className="text-sm">إلى تاريخ <input className="block w-full rounded border p-2" type="date" value={to} onChange={e => setTo(e.target.value)} /></label>
          <label className="text-sm">النطاق <select className="block w-full rounded border p-2" value={unit} onChange={e => {setUnit(e.target.value as typeof unit); setUnitNumber("");}}><option value="surah">السورة</option><option value="juz">الجزء</option><option value="hizb">الحزب</option></select></label>
          <label className="text-sm">اختيار النطاق <select className="block w-full rounded border p-2" value={unitNumber} onChange={e => setUnitNumber(e.target.value)}><option value="">الكل</option>{unit === "surah" ? QURAN_SURAHS.map(s => <option key={s.number} value={s.number}>{s.name}</option>) : Array.from({length: unit === "juz" ? 30 : 60}, (_, i) => <option key={i+1} value={i+1}>{i+1}</option>)}</select></label>
          {tab === "revision" && <label className="text-sm">نوع المتابعة <select className="block w-full rounded border p-2" value={sessionFilter} onChange={e => setSessionFilter(e.target.value)}><option value="">الكل</option>{["near_revision","distant_revision"].map(value => <option key={value} value={value}>{sessionLabel(value)}</option>)}</select></label>}
          <label className="text-sm">التقييم <select className="block w-full rounded border p-2" value={ratingFilter} onChange={e => setRatingFilter(e.target.value)}><option value="">الكل</option>{MEMORIZATION_RATING_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
          <p className="text-xs text-[#607368] sm:col-span-2">المرشحات تشمل {sectionRecords.length} سجلًا محملًا. حمّل المزيد للوصول إلى السجلات الأقدم.</p>
        </div></details>
        <div className="grid gap-3 md:grid-cols-2">
          {filteredRecords.length === 0 ? (
            <div className="rounded-2xl border border-[#DCE7DF] bg-white p-6 text-center text-sm text-[#718279] md:col-span-2">
              لا توجد سجلات في هذا القسم.
            </div>
          ) : (
            filteredRecords.map(record => (
              <article key={record.id} className="rounded-2xl border border-[#DCE7DF] bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-[#8A6A2E]">{sessionLabel(record.sessionType)}</p>
                    <h3 className="mt-1 font-bold text-[#173B2D]">
                      سورة {surahName(record.surahNumber)} · الآيات {record.ayahStart}–{record.ayahEnd}
                    </h3>
                    <p className="mt-1 text-xs text-[#718279]">{formatDate(record.date)}</p>
                    <div className="mt-2 flex flex-wrap gap-2 text-xs">
                      <span className="rounded-full bg-[#E8F3EC] px-2.5 py-1 font-bold text-[#17663B]">{recitationResultLabel(record.recitationResult)}</span>
                      <span className="rounded-full border px-2.5 py-1 font-bold" style={{ borderColor: getMemorizationRatingColor(record.rating) }}><span aria-hidden="true" className="me-1 inline-block size-2 rounded-full" style={{backgroundColor: getMemorizationRatingColor(record.rating)}} />{memorizationGradeLabel(record.rating)}</span>
                    </div>
                  </div>

                </div>
                <div className="mt-3 flex items-center gap-2 text-xs text-[#607368]">
                  {record.errorsCount === 0 ? <CheckCircle2 size={14} className="text-[#17663B]" /> : <XCircle size={14} className="text-[#B83A3A]" />}
                  <span>الأخطاء: {record.errorsCount}</span>
                </div>
                {record.focusWords && <p className="mt-2 text-sm text-[#607368]">مواضع التركيز: {record.focusWords}</p>}
                <div className="mt-3"><MushafPreviewButton surahNumber={record.surahNumber} surahName={surahName(record.surahNumber)} ayahStart={record.ayahStart} ayahEnd={record.ayahEnd} rating={record.rating} notes={record.focusWords ?? undefined} /></div>
                {record.nextAssignment && (
                  <div className="mt-3 rounded-xl bg-[#F5F8F5] p-3 text-sm leading-6 text-[#455B50]">
                    <span className="font-semibold text-[#173B2D]">التكليف القادم: </span>
                    {record.nextAssignment}
                  </div>
                )}
              </article>
            ))
          )}
        </div>
        {archiveMore.memorization && <Button type="button" variant="outline" disabled={archiveBusy !== null} onClick={() => void loadMore("memorization")}>{archiveBusy === "memorization" ? "جارٍ التحميل..." : "تحميل سجلات حفظ ومراجعة أقدم"}</Button>}
        {archiveError && <p role="alert" className="text-sm text-red-700">{archiveError}</p>}
      </section>}

      {tab === "assignments" && (!learning||modules.learning!=="ready") && <ModuleNotice status={modules.learning} retry={()=>retryModule("learning")}/>}
      {learning && modules.learning==="ready" && tab === "assignments" && <section className="space-y-4">
        <div className="flex items-center gap-2">
          <BookOpenCheck size={20} className="text-[#17663B]" />
          <h2 className="text-lg font-bold text-[#173B2D]">التكليفات القادمة ومتابعة المواضع</h2>
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          <Stat label="تكليفات الحفظ والمراجعة" value={learning.targets.length} />
          <Stat label="تكليفات متأخرة" value={learning.targets.filter(item => item.overdue && !item.completed).length} />
          <Stat label="تكليفات مكتملة" value={learning.targets.filter(item => item.completed).length} />
        </div>
        {learning.targets.length === 0 ? (
          <div className="rounded-2xl border border-[#DCE7DF] bg-white p-5 text-center text-sm text-[#718279]">
            لا توجد تكليفات محددة حاليًا من المعلم.
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {learning.targets.map(item => (
              <article key={item.id} className="rounded-2xl border border-[#DCE7DF] bg-white p-4 shadow-sm">
                <p className="font-bold text-[#173B2D]">
                  {item.targetKind === "new_memorization" ? "حفظ الجديد" : "مراجعة"} · سورة {surahName(item.surahNumber)}
                </p>
                <p className="mt-1 text-sm text-[#607368]">الآيات {item.ayahStart}–{item.ayahEnd}</p>
                <div className="mt-2"><MushafPreviewButton surahNumber={item.surahNumber} surahName={surahName(item.surahNumber)} ayahStart={item.ayahStart} ayahEnd={item.ayahEnd} rating={0} /></div>
                <p className="mt-2 text-xs text-[#718279]">موعد الإنجاز: {formatDate(item.dueOn)}</p>
                <div className="mt-3 flex flex-wrap gap-2 text-xs font-bold">
                  {item.completed ? (
                    <span className="rounded-full bg-[#E8F3EC] px-3 py-1 text-[#17663B]">مكتمل</span>
                  ) : item.overdue ? (
                    <span className="rounded-full bg-[#FDECEC] px-3 py-1 text-[#B83A3A]">متأخر ويحتاج متابعة</span>
                  ) : (
                    <span className="rounded-full bg-[#EAF3FA] px-3 py-1 text-[#256D95]">قيد الإنجاز</span>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>}

      {schoolTrack && modules.track==="ready" ? <section hidden={tab !== "school"} className="space-y-4">
        <h2 className="text-lg font-bold text-[#173B2D]">المسار الدراسي</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Stat label="المرحلة الدراسية" value={({ primary: "ابتدائي", middle: "متوسط", secondary: "ثانوي", university: "جامعي" } as Record<string, string>)[schoolTrack.educationLevel ?? ""] ?? "غير محددة"} />
          <Stat label="السنة الدراسية الحالية" value={schoolTrack.educationYear ?? "غير محددة"} />
        </div>
        <h3 className="font-bold text-[#173B2D]">المعدلات الفصلية</h3>
        {schoolTrack.terms.length === 0 ? (
          <p className="rounded-2xl border border-[#DCE7DF] bg-white p-6 text-sm text-[#607368]">لا توجد معدلات فصلية مسجلة لهذا الطالب.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {schoolTrack.terms.map(term => (
              <article key={`${term.academicYear}-${term.term}`} className="rounded-2xl border border-[#DCE7DF] bg-white p-4 shadow-sm">
                <p className="text-sm font-bold text-[#173B2D]">{term.academicYear} · {term.term}</p>
                <p className="mt-2 text-2xl font-bold text-[#17663B]">{term.score}/{term.maxScore}</p>
                <p className="mt-1 text-xs text-[#607368]">تاريخ التقييم: {formatDate(term.assessmentDate)}</p>
              </article>
            ))}
          </div>
        )}
      </section> : tab === "school" && <ModuleNotice status={modules.track} retry={()=>retryModule("track")}/>}

      {tab==="finance" && (!finance||modules.finance!=="ready") && <ModuleNotice status={modules.finance} retry={()=>retryModule("finance")}/>}
      {finance && modules.finance==="ready" && tab==="finance" && <section className="space-y-4">
        <div className="flex items-center gap-2">
          <CircleDollarSign size={21} className="text-[#17663B]" />
          <h2 className="text-lg font-bold text-[#173B2D]">المالية</h2>
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="إجمالي الرسوم" value={formatCurrency(finance.summary.totalCharged)} />
          <Stat label="المدفوع" value={formatCurrency(finance.summary.totalPaid)} />
          <Stat label="المتبقي" value={formatCurrency(finance.summary.remainingAmount)} />
          <Stat
            label="المتأخر"
            value={formatCurrency(finance.summary.overdueAmount)}
            hint={finance.summary.overdueAmount > 0 ? "مبالغ تجاوز تاريخ استحقاقها" : "لا توجد متأخرات"}
          />
        </div>
        <p className="text-xs text-[#718279]">
          الاستحقاقات المفتوحة: {finance.summary.openChargesCount} · آخر دفعة مكتملة: {formatDate(finance.summary.lastPaymentDate)}
        </p>

        {finance.summary.overdueAmount > 0 && (
          <div className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">
            <AlertTriangle className="mt-0.5 shrink-0" size={18} />
            <p>يوجد مبلغ متأخر قدره {formatCurrency(finance.summary.overdueAmount)}. يرجى مراجعة إدارة المدرسة عند الحاجة إلى توضيح.</p>
          </div>
        )}

        <div className="space-y-3">
          <h3 className="flex items-center gap-2 font-bold text-[#173B2D]">
            <ReceiptText size={18} className="text-[#17663B]" /> الاستحقاقات
          </h3>
          {finance.charges.length === 0 ? (
            <div className="rounded-2xl border border-[#DCE7DF] bg-white p-6 text-center text-sm text-[#718279]">
              لا توجد استحقاقات مالية مسجلة.
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {finance.charges.map(charge => (
                <article key={charge.id} className="rounded-2xl border border-[#DCE7DF] bg-white p-4 shadow-sm">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-medium text-[#8A6A2E]">{chargeTypeLabel(charge.chargeType)}</p>
                      <h4 className="mt-1 font-bold text-[#173B2D]">{charge.description}</h4>
                      <p className="mt-1 text-xs text-[#718279]">الاستحقاق: {formatDate(charge.dueDate)}</p>
                    </div>
                    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${chargeStatusTone(charge.status)}`}>
                      {chargeStatusLabel(charge.status)}
                    </span>
                  </div>
                  <div className="mt-4 grid grid-cols-3 gap-2 text-center text-xs">
                    <div className="rounded-xl bg-[#F5F8F5] p-2">
                      <p className="text-[#718279]">الصافي</p>
                      <p className="mt-1 font-bold text-[#173B2D]">{formatCurrency(charge.netAmount)}</p>
                    </div>
                    <div className="rounded-xl bg-[#F5F8F5] p-2">
                      <p className="text-[#718279]">المدفوع</p>
                      <p className="mt-1 font-bold text-[#173B2D]">{formatCurrency(charge.paidAmount)}</p>
                    </div>
                    <div className="rounded-xl bg-[#F5F8F5] p-2">
                      <p className="text-[#718279]">المتبقي</p>
                      <p className={`mt-1 font-bold ${charge.isOverdue ? "text-[#B83A3A]" : "text-[#173B2D]"}`}>
                        {formatCurrency(charge.remainingAmount)}
                      </p>
                    </div>
                  </div>
                  {charge.discountAmount > 0 && (
                    <p className="mt-3 text-xs text-[#607368]">
                      الخصم المطبق: {formatCurrency(charge.discountAmount)} من أصل {formatCurrency(charge.originalAmount)}
                    </p>
                  )}
                </article>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-3">
          <h3 className="font-bold text-[#173B2D]">سجل المدفوعات</h3>
          {finance.payments.length === 0 ? (
            <div className="rounded-2xl border border-[#DCE7DF] bg-white p-6 text-center text-sm text-[#718279]">
              لا توجد مدفوعات مسجلة.
            </div>
          ) : (
            <div className="overflow-hidden rounded-2xl border border-[#DCE7DF] bg-white shadow-sm">
              <div className="divide-y divide-[#E7EEE9]">
                {finance.payments.map(payment => (
                  <div key={payment.id} className="flex items-center justify-between gap-4 p-4">
                    <div>
                      <p className="text-sm font-medium text-[#173B2D]">{payment.chargeDescription}</p>
                      <p className="mt-1 text-xs text-[#718279]">
                        {formatDate(payment.paymentDate)} · {paymentMethodLabel(payment.paymentMethod)} · {paymentStatusLabel(payment.status)}
                      </p>
                    </div>
                    <p className={`shrink-0 font-bold ${payment.status === "reversed" ? "text-[#8A6A72] line-through" : "text-[#17663B]"}`}>
                      {formatCurrency(payment.amount)}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>}
      </div>
    </div>
  );
}
