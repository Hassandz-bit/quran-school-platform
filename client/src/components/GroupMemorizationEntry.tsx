import { usePageWork } from "@/contexts/WebWork";
import { useEffect, useMemo, useState } from "react";
import { BookOpenCheck, CheckCircle2, Loader2, RotateCcw, Save, Users } from "lucide-react";
import { toast } from "sonner";
import StudentAvatar from "@/components/StudentAvatar";
import MushafPreviewButton from "@/components/MushafPreviewButton";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { saveTeacherMemorizationDraft, type TeacherOfflineScope } from "@/lib/teacher-offline";
import {
  assertCurrentAppVersion,
  isStaleAppVersionError,
} from "@/lib/app-version";
import {
  MEMORIZATION_SESSION_TYPES,
  MEMORIZATION_RATING_OPTIONS,
  getMemorizationRatingColor,
  normalizeMemorizationRating,
  getDefaultMemorizationResult,
  QURAN_SURAHS,
  getMemorizationErrorMessage,
  getMemorizationSessionLabel,
  getSurahByNumber,
  saveMemorizationGroup,
  type MemorizationDraft,
  type MemorizationSessionType,
  type MemorizationSessionResult,
  type MemorizationAccuracy,
  type MemorizationStudent,
  type MemorizationTeacher,
} from "@/lib/memorization";

type GroupEntry = {
  studentId: string;
  selected: boolean;
  rating: number;
  errorsCount: number;
  recitationResult: MemorizationSessionResult;
  recitationAccuracy: MemorizationAccuracy;
  focusWords: string;
  notes: string;
  nextAssignment: string;
};

type GroupMemorizationEntryProps = {
  schoolId: string;
  userId: string;
  disabled?: boolean;
  fixedType?: MemorizationSessionType;
  onBusyChange?: (saving:boolean)=>void;
  branchId: string;
  classId: string;
  recordDate: string;
  students: MemorizationStudent[];
  teachers: MemorizationTeacher[];
  defaultTeacherId: string;
  teacherSelectionDisabled: boolean;
  onSaved: () => void;
};

const sessionOptions = MEMORIZATION_SESSION_TYPES.map(value => ({
  value,
  label: getMemorizationSessionLabel(value),
}));

export default function GroupMemorizationEntry({
  schoolId,
  userId,
  disabled = false,
  fixedType,
  onBusyChange,
  branchId,
  classId,
  recordDate,
  students,
  teachers,
  defaultTeacherId,
  teacherSelectionDisabled,
  onSaved,
}: GroupMemorizationEntryProps) {
  const pageWork=usePageWork();
  const groupKey="group:"+classId+":"+recordDate+(fixedType?":"+fixedType:"");
  const [saved]=useState(()=>{
    const draft=pageWork.get<{teacherId:string;sessionType:MemorizationSessionType;surahNumber:number;ayahStart:number;ayahEnd:number;entries:GroupEntry[]}>(groupKey);
    if(!draft||(fixedType&&draft.sessionType!==fixedType)||draft.entries.length!==students.length||!students.every((s,i)=>draft.entries[i].studentId===s.id))return;
    if(teacherSelectionDisabled?draft.teacherId!==defaultTeacherId:!teachers.some(t=>t.id===draft.teacherId))return;
    return draft;
  });
  const [teacherId, setTeacherId] = useState(saved?.teacherId??defaultTeacherId);
  const [sessionType, setSessionType] = useState<MemorizationSessionType>(fixedType??saved?.sessionType??"new_memorization");
  const [surahNumber, setSurahNumber] = useState(saved?.surahNumber??1);
  const [ayahStart, setAyahStart] = useState(saved?.ayahStart??1);
  const [ayahEnd, setAyahEnd] = useState(saved?.ayahEnd??1);
  const [entries, setEntries] = useState<GroupEntry[]>(() => saved?.entries??students.map(student => ({
    studentId: student.id,
    selected: true,
    rating: 2,
    errorsCount: 0,
    recitationResult: getDefaultMemorizationResult(sessionType),
    recitationAccuracy: "no_errors",
    focusWords: "",
    notes: "",
    nextAssignment: "",
  })));
  const [saving, setSaving] = useState(false);
  useEffect(()=>{onBusyChange?.(saving);return ()=>onBusyChange?.(false);},[onBusyChange,saving]);
  const [groupSaved, setGroupSaved] = useState(false);
  useEffect(()=>{
    if(!saving)pageWork.put(groupKey,groupSaved?undefined:{teacherId,sessionType,surahNumber,ayahStart,ayahEnd,entries});
  },[saving,groupSaved,pageWork,groupKey,teacherId,sessionType,surahNumber,ayahStart,ayahEnd,entries]);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedCount, setSavedCount] = useState(0);
  const [groupDraftId, setGroupDraftId] = useState<string | null>(null);

  const selectedSurah = useMemo(() => getSurahByNumber(surahNumber), [surahNumber]);
  const selectedCount = entries.filter(entry => entry.selected).length;
  const allSelected = entries.length > 0 && selectedCount === entries.length;
  const validPortion = ayahStart >= 1 && ayahEnd >= ayahStart && ayahEnd <= selectedSurah.ayahCount;
  const controlsDisabled = saving || groupSaved || disabled;

  const updateEntry = (studentId: string, update: Partial<GroupEntry>) => {
    if (controlsDisabled) return;
    setEntries(current => current.map(entry =>
      entry.studentId === studentId ? { ...entry, ...update } : entry
    ));
    setSaveError(null);
  };

  const handleSave = async () => {
    if (saving || groupSaved || disabled || !teacherId || !validPortion || selectedCount === 0) return;
    const selectedEntries = entries.filter(entry => entry.selected);
    const invalidEntry = selectedEntries.some(entry =>
      !Number.isInteger(entry.rating) || entry.rating < 1 || entry.rating > 5 ||
      !Number.isInteger(entry.errorsCount) || entry.errorsCount < 0 || entry.errorsCount > 100 ||
      entry.notes.trim().length > 1000 || entry.nextAssignment.trim().length > 1000
    );
    if (invalidEntry) {
      setSaveError("تحقق من التقييم والأخطاء والملاحظات لكل طالب قبل الحفظ.");
      return;
    }

    setSaving(true);
    setSaveError(null);
    if (!navigator.onLine) {
      let locallySaved = 0;
      const locallySavedStudentIds: string[] = [];
      try {
        if (!userId) throw new Error("teacher_offline_user_missing");
        const offlineScope: TeacherOfflineScope = {
          userId,
          schoolId,
          branchId,
          classId,
          recordDate,
        };
        const batchDraftId = groupDraftId ?? `group:${crypto.randomUUID()}`;
        setGroupDraftId(batchDraftId);
        for (const entry of selectedEntries) {
          const draft: MemorizationDraft = {
            recordId: null,
            teacherId,
            recordDate,
            sessionType,
            surahNumber,
            ayahStart,
            ayahEnd,
            rating: entry.rating,
            errorsCount: entry.errorsCount,
            recitationResult: entry.recitationResult,
            recitationAccuracy: entry.recitationAccuracy,
            focusWords: entry.focusWords,
            notes: entry.notes,
            nextAssignment: entry.nextAssignment,
          };
          await saveTeacherMemorizationDraft(offlineScope, entry.studentId, draft, undefined, batchDraftId, true);
          locallySaved += 1;
          locallySavedStudentIds.push(entry.studentId);
        }
        setSavedCount(locallySaved);
        setGroupSaved(true);
        toast.info("حُفظت المتابعة الجماعية محليًا، وستُزامَن سجلات الطلاب عند عودة الاتصال.");
        onSaved();
      } catch {
        setSavedCount(locallySaved);
        setEntries(current => current.map(entry =>
          locallySavedStudentIds.includes(entry.studentId) ? { ...entry, selected: false } : entry
        ));
        setSaveError("تعذر حفظ جميع سجلات المجموعة محليًا؛ احتُفظ بما نجح حفظه، وأعد المحاولة للبقية.");
        if (locallySaved > 0) {
          toast.warning(`حُفظت ${locallySaved} من ${selectedEntries.length} سجلات محليًا. أعد المحاولة للبقية.`);
          onSaved();
        } else {
          toast.error("تعذر حفظ المسودة الجماعية على هذا الجهاز.");
        }
      } finally {
        setSaving(false);
      }
      return;
    }
    try {
      await assertCurrentAppVersion();
      const result = await saveMemorizationGroup({
        schoolId,
        branchId,
        classId,
        entries: selectedEntries.map(entry => {
          const draft: MemorizationDraft = {
            recordId: null,
            teacherId,
            recordDate,
            sessionType,
            surahNumber,
            ayahStart,
            ayahEnd,
            rating: entry.rating,
            errorsCount: entry.errorsCount,
            recitationResult: entry.recitationResult,
            recitationAccuracy: entry.recitationAccuracy,
            focusWords: entry.focusWords,
            notes: entry.notes,
            nextAssignment: entry.nextAssignment,
          };
          return { studentId: entry.studentId, draft };
        }),
      });
      setSavedCount(result.savedCount);
      setGroupSaved(true);
      const successMessage = "تم حفظ المتابعة الجماعية بنجاح.";
      toast.success(successMessage);
      onSaved();
    } catch (error) {
      const message = isStaleAppVersionError(error)
        ? "توجد نسخة أحدث من المنصة. أعد تحميل الصفحة قبل الحفظ لتجنب تسجيل دفعة مكررة."
        : getMemorizationErrorMessage(error);
      setSaveError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  const handleNewGroup = () => {
    setEntries(students.map(student => ({
      studentId: student.id,
      selected: true,
      rating: 2,
      errorsCount: 0,
      recitationResult: getDefaultMemorizationResult(sessionType),
      recitationAccuracy: "no_errors",
      focusWords: "",
      notes: "",
      nextAssignment: "",
    })));
    setGroupSaved(false);
    setSavedCount(0);
    setGroupDraftId(null);
    setSaveError(null);
  };

  return (
    <Card className="border border-[#C8A26A]/30 bg-white p-4 shadow-sm md:p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 font-bold text-[#2C3E50]">
            <BookOpenCheck size={20} className="text-[#0B4738]" />
            {fixedType?getMemorizationSessionLabel(fixedType)+" · "+ "جماعي":"حفظ جماعي للحلقة"}
          </h2>
          <p className="mt-1 max-w-3xl text-sm leading-6 text-gray-600">
            {fixedType ? "حدّد السورة والآيات مرة واحدة، ثم اختر التلاميذ المشاركين وقيّم كل تلميذ على حدة." : "أدخل الجزء ونوع الجلسة مرة واحدة، ثم حدّد نتيجة الجلسة ودرجة الأداء وعدد الأخطاء وملاحظات كل طالب. تُحفظ سجلات المجموعة معًا أو لا يُحفظ أي منها."}
          </p>
        </div>
        {groupSaved && (
          <Button type="button" variant="outline" onClick={handleNewGroup}>
            <RotateCcw size={16} />
            تسجيل مجموعة جديدة
          </Button>
        )}
      </div>

      <section aria-label="بيانات الجزء المشترك" className="rounded-xl border border-gray-100 bg-gray-50/70 p-4">
        <div className="mb-3 flex items-center gap-2 text-sm font-bold text-[#0B4738]">
          <Users size={17} />
          الجزء المشترك وبيانات الحصة
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="space-y-1.5">
            <span className="text-sm font-semibold text-[#2C3E50]">المعلم</span>
            <select
              aria-label="معلم المجموعة"
              value={teacherId}
              onChange={event => setTeacherId(event.target.value)}
              disabled={teacherSelectionDisabled || controlsDisabled}
              className="h-11 w-full rounded-md border border-gray-200 bg-white px-3 text-sm disabled:bg-gray-100"
            >
              {teachers.map(teacher => <option key={teacher.id} value={teacher.id}>{teacher.fullName}</option>)}
            </select>
          </label>
          {!fixedType&&<label className="space-y-1.5">
            <span className="text-sm font-semibold text-[#2C3E50]">نوع المتابعة</span>
            <select
              aria-label="نوع متابعة المجموعة"
              value={sessionType}
              onChange={event => {
                const nextType = event.target.value as MemorizationSessionType;
                setSessionType(nextType);
                setEntries(current => current.map(entry => ({ ...entry, recitationResult: getDefaultMemorizationResult(nextType) })));
              }}
              disabled={controlsDisabled}
              className="h-11 w-full rounded-md border border-gray-200 bg-white px-3 text-sm disabled:bg-gray-100"
            >
              {sessionOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>}
          <label className="space-y-1.5">
            <span className="text-sm font-semibold text-[#2C3E50]">السورة المشتركة</span>
            <select
              aria-label="السورة المشتركة"
              value={surahNumber}
              onChange={event => {
                const nextSurah = Number(event.target.value);
                setSurahNumber(nextSurah);
                setAyahStart(1);
                setAyahEnd(1);
              }}
              disabled={controlsDisabled}
              className="h-11 w-full rounded-md border border-gray-200 bg-white px-3 text-sm disabled:bg-gray-100"
            >
              {QURAN_SURAHS.map(surah => <option key={surah.number} value={surah.number}>{surah.number}. {surah.name}</option>)}
            </select>
          </label>
          <label className="space-y-1.5">
            <span className="text-sm font-semibold text-[#2C3E50]">من الآية</span>
            <Input
              aria-label="بداية الآيات المشتركة"
              type="number"
              min={1}
              max={selectedSurah.ayahCount}
              value={ayahStart}
              disabled={controlsDisabled}
              onChange={event => setAyahStart(Number(event.target.value))}
              className="h-11"
            />
          </label>
          <label className="space-y-1.5">
            <span className="text-sm font-semibold text-[#2C3E50]">إلى الآية</span>
            <Input
              aria-label="نهاية الآيات المشتركة"
              type="number"
              min={ayahStart}
              max={selectedSurah.ayahCount}
              value={ayahEnd}
              disabled={controlsDisabled}
              onChange={event => setAyahEnd(Number(event.target.value))}
              className="h-11"
            />
            <span className="text-xs text-gray-500">الحد الأعلى لسورة {selectedSurah.name}: {selectedSurah.ayahCount}</span>
          </label>

        </div>
      </section>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-bold text-[#2C3E50]">علامات الطلاب وملاحظاتهم</h3>
          <p className="mt-1 text-xs text-gray-500">المحددون: {selectedCount} من {students.length} · التاريخ: {recordDate}</p>
        </div>
        <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-gray-200 px-3 text-sm font-semibold text-[#2C3E50]">
          <input
            type="checkbox"
            aria-label="اختيار جميع الطلاب للحفظ الجماعي"
            checked={allSelected}
            disabled={controlsDisabled}
            onChange={event => setEntries(current => current.map(entry => ({ ...entry, selected: event.target.checked })))}
            className="size-4 accent-[#0B4738]"
          />
          تحديد الجميع
        </label>
      </div>

      <div className="mt-3 space-y-3">
        {entries.map((entry, index) => {
          const student = students.find(item => item.id === entry.studentId);
          if (!student) return null;
          return (
            <article key={entry.studentId} className={`rounded-xl border p-3 md:p-4 ${entry.selected ? "border-gray-200 bg-white" : "border-gray-100 bg-gray-50/60 opacity-70"}`}>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex min-h-11 cursor-pointer items-center gap-3 text-sm font-bold text-[#2C3E50]">
                  <input
                    type="checkbox"
                    checked={entry.selected}
                    disabled={controlsDisabled}
                    onChange={event => updateEntry(student.id, { selected: event.target.checked })}
                    className="size-4 accent-[#0B4738]"
                  />
                  <StudentAvatar photoUrl={student.photoUrl} className="size-9" />
                  <span>{index + 1}. {student.fullName}</span>
                </label>
                <span className="rounded-full bg-[#0B4738]/10 px-3 py-1 text-xs font-bold text-[#0B4738]">
                  {entry.selected ? "مشارك" : "مستثنى"}
                </span>
              </div>

              {entry.selected && (
                <div className="grid gap-3 md:grid-cols-[minmax(12rem,0.8fr)_minmax(0,2fr)]">
                  <div className="space-y-3">
                    <fieldset className="space-y-2">
                      <legend className="text-xs font-semibold text-gray-600">درجة الحفظ أو المراجعة</legend>
                      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                        {MEMORIZATION_RATING_OPTIONS.map(option => (
                          <button
                            key={option.value}
                            type="button"
                            aria-pressed={normalizeMemorizationRating(entry.rating) === option.value}
                            disabled={controlsDisabled}
                            onClick={() => updateEntry(student.id, { rating: option.value })}
                            className={normalizeMemorizationRating(entry.rating) === option.value ? "min-h-10 rounded-lg border px-2 text-xs font-bold" : "min-h-10 rounded-lg border border-gray-200 bg-white px-2 text-xs font-bold text-gray-600"}
                            style={normalizeMemorizationRating(entry.rating) === option.value ? { backgroundColor: getMemorizationRatingColor(option.value), borderColor: getMemorizationRatingColor(option.value), color: option.value === 2 ? "#173B2D" : "#FFFFFF" } : undefined}
                          >
                            {option.label}
                          </button>
                        ))}
                      </div>
                    </fieldset>
                    <MushafPreviewButton
                      surahNumber={surahNumber}
                      surahName={selectedSurah.name}
                      ayahStart={ayahStart}
                      ayahEnd={ayahEnd}
                      rating={entry.rating}
                      notes={entry.notes}
                      onNotesChange={notes => updateEntry(student.id, { notes })}
                      disabled={controlsDisabled}
                      compact
                      studentName={student.fullName}
                      annotationScope={`${student.id}:${recordDate}`}
                    />
                    <label className="space-y-1.5">
                      <span className="text-xs font-semibold text-gray-600">عدد الأخطاء</span>
                      <Input
                        type="number"
                        min={0}
                        max={100}
                        value={entry.errorsCount}
                        disabled={controlsDisabled}
                        onChange={event => updateEntry(student.id, { errorsCount: Number(event.target.value) })}
                        className="h-10"
                      />
                    </label>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="space-y-1.5">
                      <span className="text-xs font-semibold text-gray-600">نتيجة التسميع</span>
                      <select value={entry.recitationResult} disabled={controlsDisabled} onChange={event => updateEntry(student.id, { recitationResult: event.target.value as MemorizationSessionResult })} className="h-10 w-full rounded-md border border-gray-200 bg-white px-3 text-sm">
                        {(sessionType === "near_revision" || sessionType === "distant_revision" ? [{ value: "revised", label: "راجع" }, { value: "not_revised", label: "لم يراجع" }] : [{ value: "memorized", label: "استظهر" }, { value: "not_memorized", label: "لم يستظهر" }]).map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                      </select>
                    </label>
                    <label className="space-y-1.5">
                      <span className="text-xs font-semibold text-gray-600">ملاحظة الطالب</span>
                      <Textarea
                        value={entry.notes}
                        maxLength={1000}
                        rows={3}
                        disabled={controlsDisabled}
                        onChange={event => updateEntry(student.id, { notes: event.target.value })}
                        placeholder="اختياري — خاصة بأداء هذا الطالب"
                        className="min-h-20 resize-y"
                      />
                    </label>
                    <label className="space-y-1.5">
                      <span className="text-xs font-semibold text-gray-600">الواجب القادم</span>
                      <Textarea
                        value={entry.nextAssignment}
                        maxLength={1000}
                        rows={3}
                        disabled={controlsDisabled}
                        onChange={event => updateEntry(student.id, { nextAssignment: event.target.value })}
                        placeholder="اختياري"
                        className="min-h-20 resize-y"
                      />
                    </label>
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </div>

      {saveError && <p className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{saveError}</p>}
      {groupSaved && (
        <p className="mt-4 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-3 text-sm font-semibold text-emerald-800" role="status">
          <CheckCircle2 size={18} />
          <span>تم حفظ المتابعة الجماعية بنجاح. عدد السجلات: {savedCount}. عدّل أي سجل فرديًا من وضع المتابعة الفردية عند الحاجة.</span>
        </p>
      )}

      <div className="sticky bottom-3 z-10 mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white/95 p-3 shadow-lg backdrop-blur">
        <p className="text-xs text-gray-500">{groupSaved ? "اكتمل التسجيل الجماعي." : "سيُحفظ الجزء المشترك في سجلات مستقلة مع ملاحظات كل طالب."}</p>
        <Button
          type="button"
          onClick={() => void handleSave()}
          disabled={controlsDisabled || selectedCount === 0 || !teacherId || !validPortion}
          className="h-11 min-w-44 bg-[#0B4738] text-white hover:bg-[#08382D]"
        >
          {saving ? <Loader2 size={18} className="animate-spin" /> : <Save size={18} />}
          {saving ? "جارٍ حفظ المجموعة..." : groupSaved ? "تم الحفظ" : "حفظ المتابعة الجماعية"}
        </Button>
      </div>
    </Card>
  );
}
