import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/contexts/LocaleContext";
import {
  checkedRegion,
  cropPaperImage,
  type PaperCandidate,
  type PaperField,
  type PaperRegion,
  reviewedCandidateValue,
  type ScannedPaperPage,
} from "@/lib/paper-local-scan";

import { isContact, readRegistrationFields } from "@/lib/registration-reader";
import { alignPaper, type Corner } from "@/lib/registration-align";
import type { ReadingMode } from "@/lib/paper-ink";

export type PaperReviewedFields = Partial<Record<PaperField, string>>;
type Props = {
  page: ScannedPaperPage;
  locked: boolean;
  onFields: (values: PaperReviewedFields) => void;
  onPhoto: (file: File | null) => void;
};
const arabicCorners = ["أعلى اليسار", "أعلى اليمين", "أسفل اليمين", "أسفل اليسار"];
const englishCorners = ["top left", "top right", "bottom right", "bottom left"];
const fields: Record<PaperField, [string, string]> = {
  firstName: ["الاسم", "First name"],
  lastName: ["اللقب", "Last name"],
  birthDate: ["تاريخ الميلاد", "Birth date"],
  previousSchool: ["المؤسسة السابقة", "Previous school"],
  guardianName: ["اسم ولي الأمر", "Guardian name"],
  guardianPhone: ["هاتف ولي الأمر", "Guardian phone"],
  guardianEmail: ["بريد ولي الأمر", "Guardian email"],
  guardianJob: ["مهنة ولي الأمر", "Guardian occupation"],
};
const templateIds: Record<PaperField, string> = {
  firstName: "first_name",
  lastName: "last_name",
  birthDate: "birth_date",
  previousSchool: "previous_school",
  guardianName: "guardian_name",
  guardianPhone: "guardian_phone",
  guardianEmail: "guardian_email",
  guardianJob: "guardian_job",
};
function getTemplateRegion(id: string): PaperRegion {
  const sheet = document.querySelector<HTMLElement>(".smart-sheet");
  const field = sheet?.querySelector<HTMLElement>('[data-paper-field="' + id + '"]');
  const target = id === "student_photo" ? field : field?.querySelector<HTMLElement>(".smart-writing");
  if (!sheet || !target) throw new Error("template_unavailable");
  const outer = sheet.getBoundingClientRect(), box = target.getBoundingClientRect();
  // QOS-PAPER-V1 is printed with 7mm page margins, a 196mm sheet and A4 paper.
  // These positions are proposals ONLY, requiring human confirmation on the actual scan.
  const pxPerMm = outer.width / 196;
  if (pxPerMm < 1) throw new Error("template_unavailable");
  const inset = id === "student_photo" ? 2 / pxPerMm : 0;
  return checkedRegion({
    x: (7 + (box.left - outer.left) / pxPerMm + inset) / 210,
    y: (7 + (box.top - outer.top) / pxPerMm + inset) / 297,
    width: (box.width / pxPerMm - 2 * inset) / 210,
    height: (box.height / pxPerMm - 2 * inset) / 297,
  });
}
function useBlobUrl(blob: Blob | null) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!blob) {
      setUrl("");
      return;
    }
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}

export default function PaperScanReview({ page, locked, onFields, onPhoto }: Props) {
  const { locale } = useLocale();
  const ar = locale === "ar", t = (a: string, b: string) => ar ? a : b;
  const [aligned, setAligned] = useState<Blob | null>(null);
  const [corners, setCorners] = useState<Corner[] | null>(null);
  const [mode, setMode] = useState<ReadingMode>(ar ? "handwriting" : "latin");
  const image = aligned ?? page.image;
  const url = useBlobUrl(image);
  const cancel = useRef<AbortController | null>(null);
  const steps = ar ? arabicCorners : englishCorners;
  const [field, setField] = useState<PaperField | "photo">("firstName");
  const [selected, setSelected] = useState(false);
  const [region, setRegion] = useState<PaperRegion>({ x: .1, y: .1, width: .4, height: .1 });
  const [candidate, setCandidate] = useState<PaperCandidate | null>(null);
  const [allCandidates, setAllCandidates] = useState<PaperCandidate[]>([]);
  const [progress, setProgress] = useState("");
  const [values, setValues] = useState<PaperReviewedFields>({});
  const [photo, setPhoto] = useState<Blob | null>(null);
  const photoUrl = useBlobUrl(photo);
  const [acceptedPhoto, setAcceptedPhoto] = useState(false);
  const [templateConfirmed, setTemplateConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [point, setPoint] = useState<{ x: number; y: number } | null>(null);
  const seq = useRef(0);
  useEffect(() => {
    return () => {
      seq.current += 1;
      cancel.current?.abort();
    };
  }, []);
  const update = (name: PaperField, value: string) => {
    const next = { ...values, [name]: value };
    setValues(next);
    onFields(next);
  };
  const move = (name: keyof PaperRegion, n: number) => {
    const v = Math.max(0, Math.min(1, n / 100));
    const next = { ...region, [name]: v };
    if (name === "x") next.width = Math.min(next.width, 1 - next.x);
    if (name === "y") next.height = Math.min(next.height, 1 - next.y);
    if (name === "width") next.width = Math.min(v, 1 - next.x);
    if (name === "height") next.height = Math.min(v, 1 - next.y);
    if (next.width >= .005 && next.height >= .005) {
      setRegion(next);
      setSelected(true);
      setPoint(null);
    }
    setCandidate(null);
    if (field === "photo") {
      setPhoto(null);
      setAcceptedPhoto(false);
      onPhoto(null);
    }
  };
  const selectTemplate = () => {
    try {
      setRegion(getTemplateRegion(field === "photo" ? "student_photo" : templateIds[field]));
      setSelected(true);
      setPoint(null);
      setCandidate(null);
      setError("");
    } catch {
      setError(
        t("تعذر تحديد منطقة القالب؛ حددها يدويًا.", "Template position unavailable; select it manually."),
      );
    }
  };
  const resetPosition = () => {
    setPoint(null);
    setSelected(false);
    setCandidate(null);
    setAllCandidates([]);
    setTemplateConfirmed(false);
    setPhoto(null);
    setAcceptedPhoto(false);
    onPhoto(null);
    setError("");
  };
  const align = async (points: Corner[]) => {
    setBusy(true);
    const token = ++seq.current;
    try {
      const straight = await alignPaper(page.image, points);
      if (seq.current === token) {
        setAligned(straight);
        resetPosition();
      }
    } catch {
      setError(t("تأكد من ترتيب زوايا الورقة الأربع وأعد المحاولة.", "Check the four corners and try again."));
    } finally {
      if (seq.current === token) {
        setBusy(false);
        setCorners(null);
      }
    }
  };
  const analyze = async () => {
    if (locked || busy || !selected || point) return;
    const token = ++seq.current;
    setBusy(true);
    setError("");
    setCandidate(null);
    try {
      if (field === "photo") {
        const crop = await cropPaperImage(image, region);
        if (token === seq.current) {
          setPhoto(crop);
          setAcceptedPhoto(false);
          onPhoto(null);
        }
      } else {
        cancel.current = new AbortController();
        const [result] = await readRegistrationFields(
          image,
          [{ region, field }],
          mode,
          undefined,
          cancel.current.signal,
        );
        if (token === seq.current) {
          setCandidate(result);
          setAllCandidates((old) => old.map((c) => c.field === result.field ? result : c));
        }
      }
    } catch {
      if (token === seq.current) {
        setError(
          t(
            "تعذر التحليل المحلي. حدد منطقة أوضح أو أدخل البيانات يدويًا.",
            "Local analysis failed. Select a clearer region or enter the data manually.",
          ),
        );
      }
    } finally {
      if (token === seq.current) setBusy(false);
    }
  };
  const analyzeTemplate = async () => {
    if (locked || busy || !templateConfirmed) return;
    const token = ++seq.current;
    setBusy(true);
    setError("");
    setAllCandidates([]);
    setCandidate(null);
    setProgress("");
    try {
      const requests = (Object.keys(templateIds) as PaperField[]).map((field) => ({
        field,
        region: getTemplateRegion(templateIds[field]),
      }));
      cancel.current = new AbortController();
      setProgress("0/" + requests.length);
      const results = await readRegistrationFields(image, requests, mode, (done, total) => {
        if (token === seq.current) setProgress(done + "/" + total);
      }, cancel.current.signal);
      if (token === seq.current) setAllCandidates(results);
      // A proposed crop still requires explicit visual approval.
      const crop = await cropPaperImage(image, getTemplateRegion("student_photo"));
      if (token === seq.current) {
        setPhoto(crop);
        setAcceptedPhoto(false);
        onPhoto(null);
      }
    } catch {
      if (token === seq.current) {
        setError(
          t(
            "تعذر تحليل القالب بالكامل. استخدم استخراج الحقول منفردة.",
            "Full template analysis failed. Read individual fields instead.",
          ),
        );
      }
    } finally {
      if (token === seq.current) {
        setBusy(false);
        setProgress("");
      }
    }
  };
  const acceptPhoto = () => {
    if (!photo || locked || busy) return;
    onPhoto(new File([photo], "student-photo.jpg", { type: "image/jpeg" }));
    setAcceptedPhoto(true);
  };
  const handlePoint = (event: React.PointerEvent<HTMLImageElement>) => {
    if (locked || busy) return;
    const box = event.currentTarget.getBoundingClientRect();
    const p = {
      x: Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)),
      y: Math.max(0, Math.min(1, (event.clientY - box.top) / box.height)),
    };
    if (corners) {
      const next = [...corners, p];
      setCorners(next);
      if (next.length === 4) void align(next);
      return;
    }
    if (!point) {
      setPoint(p);
      return;
    }
    const next = {
      x: Math.min(p.x, point.x),
      y: Math.min(p.y, point.y),
      width: Math.abs(p.x - point.x),
      height: Math.abs(p.y - point.y),
    };
    if (next.width >= .005 && next.height >= .005) {
      setRegion(next);
      setSelected(true);
      setCandidate(null);
      if (field === "photo") {
        setPhoto(null);
        setAcceptedPhoto(false);
        onPhoto(null);
      }
    }
    setPoint(null);
  };
  function review(item: PaperCandidate, single: boolean) {
    const label = fields[item.field][ar ? 0 : 1];
    const r = item.region;
    const valid = reviewedCandidateValue(item.field, item.text);
    const accepted = !!valid && values[item.field] === valid;
    const edit = (text: string) => {
      if (values[item.field] !== undefined) {
        const remaining = { ...values };
        delete remaining[item.field];
        setValues(remaining);
        onFields(remaining);
      }
      const next = { ...item, text };
      if (single) setCandidate(next);
      setAllCandidates((old) => old.map((c) => c.field === item.field ? next : c));
    };
    return (
      <article
        key={item.field}
        className={"space-y-2 rounded-xl border p-3 " +
          (accepted ? "border-emerald-300 bg-emerald-50/60" : "border-slate-200 bg-white")}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h5 className="text-sm font-bold">{label}</h5>
          <span className={"text-xs " + (accepted ? "text-emerald-800" : "text-amber-900")}>
            {accepted
              ? t("تم الاعتماد", "Approved")
              : item.text
              ? t("راجع التهجئة", "Check the spelling")
              : t("يحتاج إدخالًا يدويًا", "Manual entry needed")}
          </span>
        </div>
        {url && (
          <svg
            role="img"
            aria-label={t("الأصل المكتوب", "Original writing") + " · " + label}
            className="block h-20 w-full rounded-lg border bg-slate-50"
            viewBox={[r.x * pageWidth, r.y * pageHeight, r.width * pageWidth, r.height * pageHeight].join(
              " ",
            )}
            preserveAspectRatio="xMidYMid meet"
            overflow="hidden"
          >
            <svg width={pageWidth} height={pageHeight} x={0} y={0}>
              <clipPath id={"crop-" + item.field + (single ? "-one" : "")}>
                <rect
                  x={r.x * pageWidth}
                  y={r.y * pageHeight}
                  width={r.width * pageWidth}
                  height={r.height * pageHeight}
                />
              </clipPath>
              <image
                href={url}
                width={pageWidth}
                height={pageHeight}
                preserveAspectRatio="none"
                clipPath={"url(#crop-" + item.field + (single ? "-one" : "") + ")"}
              />
            </svg>
          </svg>
        )}
        {item.unavailable && (
          <p className="text-xs text-amber-900">
            {t(
              "تعذّر تشغيل القارئ المحلي. راجع اتصالك لتحميل النموذج أو أدخل النص من الصورة.",
              "Local reader unavailable. Check the model download or transcribe the crop.",
            )}
          </p>
        )}
        <label className="block text-xs">
          {single ? t("صحح النتيجة ثم اعتمدها في النموذج", "Correct the result before accepting it") : label}
          <input
            autoComplete="off"
            className="mt-1 block w-full rounded-md border border-slate-300 bg-white p-2 text-base"
            dir={isContact(item.field) ? "ltr" : mode === "latin" ? "ltr" : "rtl"}
            disabled={locked || busy}
            value={item.text}
            placeholder={t("اكتب ما يظهر في الصورة", "Transcribe the image")}
            onChange={(e) => edit(e.target.value)}
          />
        </label>
        {item.text && !valid && (
          <p className="text-xs text-red-700">
            {t("راجع صيغة الحقل قبل الاعتماد.", "Check the format before approving.")}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            disabled={locked || busy || !valid || accepted}
            onClick={() => update(item.field, valid)}
          >
            {accepted
              ? t("اعتُمد الحقل", "Approved")
              : single
              ? t("اعتماد هذا الحقل للمراجعة", "Use this reviewed field")
              : t("اعتماد الحقل", "Approve field")}
          </Button>
          {!single && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={locked || busy}
              onClick={() => {
                setField(item.field);
                setSelected(true);
                setRegion(item.region);
                setPoint(null);
                setCandidate(null);
                document.getElementById("paper-select-area")?.scrollIntoView({ block: "center" });
              }}
            >
              {t("ضبط القص", "Adjust crop")}
            </Button>
          )}
        </div>
      </article>
    );
  }
  const pageHeight = aligned ? 297 : page.height, pageWidth = aligned ? 210 : page.width;
  return (
    <section
      className="space-y-3 rounded-xl border bg-white p-3 sm:p-4"
      aria-label={t("استخراج البيانات محليًا", "Local field extraction")}
    >
      <h3 className="font-bold text-[#0B4738]">
        {t("استخراج البيانات والصورة من الصفحة", "Extract fields and photo from page")}
      </h3>
      <p className="text-xs leading-6 text-amber-800">
        {t(
          "تُقرأ الكتابة على جهازك وقد تخطئ القراءة في الأسماء والنقاط. إذا لم تتفق قراءتان عربيتان يُترك الحقل فارغًا لتكتبه من الصورة. لا يُحفظ شيء دون مراجعتك.",
          "Reading stays on this device. Check names and dots carefully. If two Arabic readings do not agree, transcribe the crop. Nothing is saved without review.",
        )}
      </p>
      <div className="grid gap-3 lg:grid-cols-2">
        <div className="min-w-0 lg:sticky lg:top-3 lg:self-start">
          <div
            id="paper-select-area"
            className="relative mx-auto max-w-[500px] overflow-hidden border"
            dir="ltr"
          >
            {url && (
              <img
                src={url}
                alt={t("الصفحة الممسوحة", "Scanned page")}
                className="block h-auto w-full cursor-crosshair"
                onPointerUp={handlePoint}
                draggable={false}
              />
            )}
            {corners?.map((p, i) => (
              <span
                key={i}
                className="pointer-events-none absolute grid size-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-emerald-800 text-xs text-white"
                style={{ left: p.x * 100 + "%", top: p.y * 100 + "%" }}
              >
                {i + 1}
              </span>
            ))}
            {point && (
              <span
                className="pointer-events-none absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-emerald-700"
                style={{ left: point.x * 100 + "%", top: point.y * 100 + "%" }}
              />
            )}
            {!corners && selected && !point && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute border-2 border-emerald-600 bg-emerald-400/10"
                style={{
                  left: region.x * 100 + "%",
                  top: region.y * 100 + "%",
                  width: region.width * 100 + "%",
                  height: region.height * 100 + "%",
                }}
              />
            )}
          </div>
          {corners
            ? (
              <div className="mt-2 rounded-lg bg-emerald-50 p-3">
                <p role="status" className="text-sm font-bold">
                  {busy
                    ? t("جارٍ تقويم الصفحة…", "Straightening…")
                    : t("المس زاوية الورقة", "Tap the paper corner") + " · " + steps[corners.length]}
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => setCorners(null)}
                >
                  {t("إلغاء", "Cancel")}
                </Button>
              </div>
            )
            : (
              <>
                <p className="mt-1 text-xs text-slate-600">
                  {point ? t("انقر الزاوية الثانية لتحديد المنطقة.", "Choose the second corner.") : t(
                    "انقر زاويتين حول النص أو الصورة لضبط القص.",
                    "Click two corners around the text or photo.",
                  )}
                </p>
                <Button
                  type="button"
                  className="mt-2"
                  size="sm"
                  variant="outline"
                  disabled={locked || busy}
                  onClick={() => {
                    setPoint(null);
                    if (aligned) {
                      setAligned(null);
                      resetPosition();
                    } else setCorners([]);
                  }}
                >
                  {aligned
                    ? t("العودة إلى الصورة الأصلية", "Use original photo")
                    : t("تقويم صورة مائلة بأربع زوايا", "Straighten using four corners")}
                </Button>
                <p className="mt-1 text-xs text-slate-600">
                  {t(
                    "لصورة الهاتف، حدّد زوايا الورقة قبل قراءة القالب. يبقى الأصل محفوظًا دون قص.",
                    "For camera photos, mark the paper corners before reading the template. The original archive stays intact.",
                  )}
                </p>
              </>
            )}
        </div>
        <fieldset className="space-y-3 min-w-0" disabled={!!corners}>
          <label className="block text-sm font-semibold">
            {t("نوع الكتابة في حقول الأسماء", "Name field writing style")}
            <select
              value={mode}
              disabled={locked || busy}
              className="mt-1 block w-full rounded-md border bg-white p-2"
              onChange={(e) => {
                setMode(e.target.value as ReadingMode);
                setCandidate(null);
                setAllCandidates([]);
                setError("");
              }}
            >
              <option value="handwriting">{t("عربي بخط اليد", "Arabic handwriting")}</option>
              <option value="print">{t("عربي مطبوع", "Printed Arabic")}</option>
              <option value="latin">{t("حروف لاتينية", "Latin script")}</option>
            </select>
          </label>
          <label className="block text-sm">
            {t("الحقل المراد استخراجه", "Field to extract")}
            <select
              disabled={busy || locked}
              value={field}
              onChange={(e) => {
                const next = e.target.value as PaperField | "photo";
                setField(next);
                setCandidate(null);
                setPoint(null);
                setSelected(false);
                setError("");
                if (templateConfirmed) {
                  try {
                    setRegion(getTemplateRegion(next === "photo" ? "student_photo" : templateIds[next]));
                    setSelected(true);
                  } catch {
                    setSelected(false);
                  }
                }
              }}
              className="mt-1 block w-full rounded-md border p-2"
            >
              {Object.entries(fields).map(([key, labels]) => (
                <option key={key} value={key}>{labels[ar ? 0 : 1]}</option>
              ))}
              <option value="photo">{t("صورة التلميذ", "Student photo")}</option>
            </select>
          </label>
          <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-1 size-4 shrink-0 accent-emerald-800"
                checked={templateConfirmed}
                disabled={locked || busy}
                onChange={(e) => {
                  setTemplateConfirmed(e.target.checked);
                  if (e.target.checked) selectTemplate();
                  else {
                    setSelected(false);
                    setPoint(null);
                  }
                }}
              />
              {t(
                "أستخدم استمارة المدرسة QOS-PAPER-V1 بنفس اللغة، والصفحة مضبوطة على مقاس A4.",
                "This is a QOS-PAPER-V1 form in the same language, aligned to A4. Suggest the field position.",
              )}
            </label>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                disabled={!templateConfirmed || busy || locked}
                onClick={selectTemplate}
              >
                {t("اقتراح منطقة الحقل", "Suggest field region")}
              </Button>
              <Button
                className="bg-[#0b4738] text-white"
                disabled={!templateConfirmed || busy || locked}
                onClick={() => void analyzeTemplate()}
              >
                {t("قراءة الاستمارة كاملة", "Read the whole form")}
              </Button>
            </div>
          </div>
          {!selected && !corners && (
            <p className="text-sm leading-6 text-slate-700">
              {t(
                "لقراءة حقل واحد، اختر الحقل ثم المس زاويتين متقابلتين حول الكتابة وحدها دون العنوان.",
                "For a single field, select its name, then tap opposite corners around just the writing, excluding the label.",
              )}
            </p>
          )}
          {busy && !corners && (
            <div role="status" className="space-y-2 text-xs text-slate-700">
              <p>{t("جارٍ التحليل على جهازك", "Reading on this device")} {progress}</p>
              <progress
                className="w-full accent-emerald-800"
                max={8}
                value={progress ? parseInt(progress) : undefined}
              />
              <p>
                {t(
                  "قد يستغرق تحميل القارئ في أول مرة بعض الوقت. تبقى الصورة على جهازك.",
                  "First use may take longer while the model downloads. The image stays on your device.",
                )}
              </p>
            </div>
          )}
          <details>
            <summary className="cursor-pointer text-xs font-semibold text-slate-700">
              {t("ضبط حدود القص بدقة", "Fine-tune the crop")}
            </summary>
            <div className="mt-3 grid grid-cols-2 gap-2" dir="ltr">
              {(["x", "y", "width", "height"] as const).map((key) => (
                <label key={key} className="text-xs">
                  {ar ? { x: "من اليسار", y: "من الأعلى", width: "العرض", height: "الارتفاع" }[key] : key}
                  <input
                    aria-label={key}
                    type="range"
                    min={0}
                    max={100}
                    step={.1}
                    value={region[key] * 100}
                    disabled={busy || locked}
                    onChange={(e) => move(key, Number(e.target.value))}
                    className="block w-full"
                  />
                </label>
              ))}
            </div>
          </details>
          {selected && !point && url && (
            <div className="overflow-hidden rounded-md border bg-white">
              <svg
                role="img"
                aria-label={t("معاينة التحديد", "Selection preview")}
                className="h-20 w-full"
                viewBox={[
                  region.x * pageWidth,
                  region.y * pageHeight,
                  region.width * pageWidth,
                  region.height * pageHeight,
                ].join(" ")}
                preserveAspectRatio="xMidYMid meet"
              >
                <clipPath id="paper-preview-clip">
                  <rect
                    x={region.x * pageWidth}
                    y={region.y * pageHeight}
                    width={region.width * pageWidth}
                    height={region.height * pageHeight}
                  />
                </clipPath>
                <image
                  href={url}
                  width={pageWidth}
                  height={pageHeight}
                  preserveAspectRatio="none"
                  clipPath="url(#paper-preview-clip)"
                />
              </svg>
            </div>
          )}
          <Button disabled={locked || busy || !selected || !!point} onClick={() => void analyze()}>
            {busy
              ? t("جارٍ التحليل المحلي...", "Processing locally...")
              : field === "photo"
              ? t("قص الصورة المحددة", "Crop selected photo")
              : t("قراءة النص المحدد", "Read selected text")}
          </Button>
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          {busy && (
            <Button
              type="button"
              variant="ghost"
              disabled={!!corners}
              onClick={() => {
                ++seq.current;
                cancel.current?.abort();
                setBusy(false);
                setProgress("");
              }}
            >
              {t("إيقاف القراءة", "Stop reading")}
            </Button>
          )}
          {candidate && review(candidate, true)}
          {allCandidates.length > 0 && (
            <div className="space-y-3">
              <h4 className="text-sm font-bold">
                {t("راجع الحقول مع صورها", "Review against the original")} ·{" "}
                {allCandidates.filter((c) => values[c.field]).length}/{allCandidates.length}
              </h4>
              {allCandidates.filter((item) => item.field !== candidate?.field).map((item) =>
                review(item, false)
              )}
            </div>
          )}
          {photoUrl && (
            <div className="rounded-lg border p-3">
              <img
                src={photoUrl}
                alt={t("الصورة المقصوصة", "Cropped photo")}
                className="mx-auto max-h-48 max-w-full object-contain"
              />
              <Button
                variant="outline"
                className="mt-2"
                disabled={locked || busy || acceptedPhoto}
                onClick={acceptPhoto}
              >
                {acceptedPhoto
                  ? t("اعتُمدت الصورة", "Photo accepted")
                  : t("اعتماد الصورة بعد فحصها", "Approve the reviewed photo")}
              </Button>
            </div>
          )}
          {Object.keys(values).length > 0 && (
            <div className="space-y-2 rounded-lg border p-3">
              <h4 className="text-sm font-bold">
                {t("الحقول المعتمدة للمراجعة", "Fields approved for review")}
              </h4>
              {Object.entries(values).map(([key, value]) => (
                <div key={key} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span>
                    {fields[key as PaperField][ar ? 0 : 1]} · <bdi className="break-all">{value}</bdi>
                  </span>
                  <button
                    type="button"
                    disabled={locked || busy}
                    className="font-semibold text-[#0b4738] underline"
                    onClick={() => {
                      const next = { ...values };
                      delete next[key as PaperField];
                      setValues(next);
                      onFields(next);
                    }}
                  >
                    {t("إلغاء الاعتماد", "Undo approval")}
                  </button>
                </div>
              ))}
            </div>
          )}
        </fieldset>
      </div>
    </section>
  );
}
