import { useEffect, useState } from "react";
import { Check, Pencil, UserRound, UsersRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { studyActivities, uniformModes, type StudyModes } from "@/lib/class-study-modes";
import { canConfigureClass, updateStudyModes, type ClassRow } from "@/lib/classes";

const titles = {
  new_hifz: ["الحفظ الجديد", "New memorization"],
  new_memorization: ["التسميع الجديد", "New recitation"],
  near_revision: ["المراجعة القريبة", "Recent revision"],
  distant_revision: ["المراجعة البعيدة", "Distant revision"],
};
const options = [
  ["individual", "فردي", "Individual", UserRound],
  ["group", "جماعي", "Group", UsersRound],
] as const;

export function ModeSummary({ modes, ar }: { modes?: StudyModes | null; ar: boolean }) {
  if (!modes) return null;
  return (
    <div className="mt-1 flex flex-wrap gap-1 text-xs font-medium">
      {options.map(([value, a, b, Icon]) => {
        const matches = studyActivities.filter((k) => modes[k] === value);
        if (!matches.length) return null;
        return (
          <span
            key={value}
            className="inline-flex items-center gap-1 rounded-md bg-[#eaf4ee] px-2 py-1 text-[#15513d]"
          >
            <Icon size={14} aria-hidden />
            {ar ? a : b} · {matches.map((k) => titles[k][ar ? 0 : 1]).join(ar ? "، " : ", ")}
          </span>
        );
      })}
    </div>
  );
}
export function StudyModeEditor({
  modes,
  onChange,
  disabled,
  ar,
}: {
  modes: StudyModes;
  onChange: (value: StudyModes) => void;
  disabled: boolean;
  ar: boolean;
}) {
  return (
    <section className="space-y-4 rounded-2xl border border-[#d8e6de] bg-white p-4 text-[#173b2d]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-bold">{ar ? "طريقة الحفظ والمراجعة" : "Memorization and revision settings"}</h2>
        <div className="flex flex-wrap gap-2">
          {options.map(([mode, a, b]) => (
            <Button
              key={mode}
              type="button"
              variant="outline"
              size="sm"
              disabled={disabled || studyActivities.every((k) => modes[k] === mode)}
              onClick={() => onChange(uniformModes(mode))}
            >
              {ar ? "الكل " + a : "All " + b}
            </Button>
          ))}
        </div>
      </div>
      <p className="text-sm leading-6 text-slate-600">
        {ar
          ? "في الجماعي يحدّد المعلم السورة والآيات مرة واحدة للحلقة. في الفردي يحدّد مقطعًا لكل تلميذ. تبقى الدرجة والأخطاء والملاحظات خاصة بكل تلميذ."
          : "Group activities use one passage for the class. Individual activities use a passage per student. Grades, errors and notes always remain individual."}
      </p>
      <div className="grid gap-3 md:grid-cols-2">
        {studyActivities.map((k) => (
          <fieldset
            key={k}
            disabled={disabled}
            className="min-w-0 rounded-xl border border-[#dce8e0] px-3 pb-3 pt-1"
          >
            <legend className="px-1 text-sm font-bold">{titles[k][ar ? 0 : 1]}</legend>
            <div className="mt-1 flex gap-1 rounded-xl bg-[#f3f6f4] p-1">
              {options.map(([value, a, b, Icon]) => (
                <label key={value} className="relative min-w-0 flex-1">
                  <input
                    type="radio"
                    name={"mode-" + k}
                    value={value}
                    checked={modes[k] === value}
                    onChange={() => onChange({ ...modes, [k]: value })}
                    className="peer sr-only"
                  />
                  <span className="flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-1 text-sm font-semibold text-slate-600 peer-checked:bg-[#0b4738] peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-amber-600 peer-disabled:opacity-60">
                    <Icon size={16} aria-hidden />
                    {ar ? a : b}
                    {modes[k] === value && <Check size={14} aria-hidden />}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        ))}
      </div>
    </section>
  );
}
export function ClassModeSettings({
  schoolId,
  item,
  ar,
  onSaved,
}: {
  schoolId: string;
  item: ClassRow;
  ar: boolean;
  onSaved: () => void;
}) {
  const [canEdit, setCanEdit] = useState(false),
    [editing, setEditing] = useState(false),
    [busy, setBusy] = useState(false),
    [failed, setFailed] = useState(false);
  const [value, setValue] = useState(item.study_modes ?? uniformModes("individual"));
  useEffect(() => {
    let live = true;
    void canConfigureClass(schoolId, item.branch_id)
      .then((ok) => {
        if (live) setCanEdit(ok);
      })
      .catch(() => {
        if (live) setCanEdit(false);
      });
    return () => {
      live = false;
    };
  }, [schoolId, item.branch_id]);
  const save = async () => {
    if (!canEdit || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await updateStudyModes(schoolId, item, value);
      setEditing(false);
      onSaved();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-3 rounded-2xl border border-[#dce8e0] bg-white p-4">
      {!editing ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="font-bold text-[#173B2D]">
              {ar ? "طريقة الحفظ والمراجعة" : "Memorization and revision settings"}
            </h2>
            {item.study_modes ? (
              <ModeSummary modes={item.study_modes} ar={ar} />
            ) : (
              <p className="mt-1 text-sm text-slate-600">
                {ar
                  ? "لم تُخصّص الأنشطة بعد. ما زال الاختيار متاحًا للمعلم."
                  : "Activities are not configured yet. The teacher can still choose."}
              </p>
            )}
          </div>
          {canEdit && (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setValue(item.study_modes ?? uniformModes("individual"));
                setEditing(true);
                setFailed(false);
              }}
            >
              <Pencil size={15} />
              {ar ? "تخصيص الأنشطة" : "Configure activities"}
            </Button>
          )}
        </div>
      ) : (
        <>
          <StudyModeEditor modes={value} onChange={setValue} disabled={busy} ar={ar} />
          <p className="text-sm text-slate-600">
            {ar
              ? "يُطبّق التغيير على الإدخال الجديد. تبقى السجلات والكشوف الصادرة سابقًا كما هي."
              : "Changes apply to new entries. Existing records and issued sheets are preserved."}
          </p>
          {failed && (
            <p role="alert" className="text-sm text-red-700">
              {ar
                ? "تعذر حفظ الاختيارات. حدّث الصفحة وتحقق من صلاحية إدارة الحلقة."
                : "Could not save settings. Refresh and check class management permission."}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={busy} onClick={() => void save()}>
              {ar ? "حفظ التخصيص" : "Save settings"}
            </Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => setEditing(false)}>
              {ar ? "إلغاء" : "Cancel"}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
