import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/contexts/LocaleContext";
import type { PaperCandidate, PaperField, ScannedPaperPage } from "@/lib/paper-local-scan";
import { cropPaperImage } from "@/lib/paper-local-scan";
import { alignPaper, type Corner } from "@/lib/registration-align";
import { isContact, readRegistrationPage, type PageReading } from "@/lib/registration-reader";
import { formValue, levels, registrationDraft, relations, suggestedValue, type PaperValues } from "@/lib/registration-values";
import type { ReadingMode } from "@/lib/paper-ink";

export type PaperReviewedFields = PaperValues;
type Props = {
  page: ScannedPaperPage;
  locked: boolean;
  values: PaperValues;
  onFields: (values: PaperValues) => void;
  onPhoto: (file: File | null) => void;
  onBusy: (busy: boolean) => void;
};
const paperCorners = {
  ar: ["أعلى اليسار", "أعلى اليمين", "أسفل اليمين", "أسفل اليسار"],
  en: ["top left", "top right", "bottom right", "bottom left"],
};
const labels: Record<PaperField, [string, string]> = {
  firstName: ["الاسم", "First name"], lastName: ["اللقب", "Last name"],
  birthDate: ["تاريخ الميلاد", "Birth date"], previousSchool: ["المؤسسة السابقة", "Previous school"],
  educationLevel: ["الطور الدراسي", "Education level"], educationYear: ["السنة الدراسية", "School year"],
  guardianName: ["اسم ولي الأمر", "Guardian name"], guardianRelation: ["صلة القرابة", "Relationship"],
  guardianPhone: ["هاتف ولي الأمر", "Guardian phone"], guardianEmail: ["بريد ولي الأمر", "Guardian email"],
  guardianJob: ["مهنة ولي الأمر", "Guardian occupation"], startDate: ["تاريخ بدء الدراسة", "Study start date"],
};

function useBlobUrl(blob: Blob | null) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!blob) { setUrl(""); return; }
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}

function WritingPreview({ item, url, label, width, height }: {
  item: PaperCandidate; url: string; label: string; width: number; height: number;
}) {
  const r = item.region;
  // Clip the original scan, not the thresholded image the model saw.
  return <div className="flex h-16 items-center overflow-hidden rounded-lg border bg-slate-50" dir="ltr">
    <div className="relative mx-auto max-h-full w-full overflow-hidden"
      style={{ aspectRatio: (width * r.width) / (height * r.height), maxWidth: 64 * (width * r.width) / (height * r.height) }}>
      <img alt={label} src={url} className="absolute max-w-none"
        style={{ width: 100 / r.width + "%", height: 100 / r.height + "%", left: -r.x * 100 / r.width + "%", top: -r.y * 100 / r.height + "%" }} />
    </div>
  </div>;
}

export default function PaperScanReview({ page, locked, values, onFields, onPhoto, onBusy }: Props) {
  const { locale } = useLocale();
  const ar = locale === "ar", t = (a: string, b: string) => ar ? a : b;
  const corners = ar ? paperCorners.ar : paperCorners.en;
  const [aligned, setAligned] = useState<Blob | null>(null);
  const image = aligned ?? page.image;
  const url = useBlobUrl(image);
  const [result, setResult] = useState<PageReading | null>(null);
  const [partial, setPartial] = useState<PaperCandidate[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [progress, setProgress] = useState<[number, number] | null>(null);
  const [override, setOverride] = useState<ReadingMode>();
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [acceptedPhoto, setAcceptedPhoto] = useState(false);
  const photoUrl = useBlobUrl(photo);
  const [tool, setTool] = useState<"align" | "photo" | null>(null);
  const [points, setPoints] = useState<Corner[]>([]);
  const [expanded, setExpanded] = useState(false);
  const active = useRef<AbortController | null>(null);
  // Corrections, including a deliberate deletion, win over every retry.
  const edits = useRef<PaperValues>({ ...values });
  const start = () => {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setProgress(null);
    setBusy(true);
    onBusy(true);
    setError("");
    return controller.signal;
  };
  const finish = () => {
    active.current = null;
    setBusy(false);
    onBusy(false);
    setProgress(null);
  };
  const changePhoto = (blob: Blob | null) => {
    setPhoto(blob);
    setAcceptedPhoto(false);
    onPhoto(null);
  };
  const read = async (source: Blob, mode?: ReadingMode, newGeometry = false) => {
    const signal = start();
    setResult(null);
    setPartial([]);
    onFields({ ...edits.current });
    try {
      const analysis = await readRegistrationPage(source, mode, (done, total, candidates) => {
        if (signal.aborted) return;
        setProgress([done, total]);
        if (candidates) {
          setPartial(candidates);
          onFields({ ...registrationDraft(candidates), ...edits.current });
        }
      }, signal);
      if (signal.aborted) return;
      const draft = registrationDraft(analysis.candidates);
      onFields({ ...draft, ...edits.current });
      setResult(analysis);
      if (newGeometry || (!acceptedPhoto && !photo)) changePhoto(analysis.photo);
    } catch (e) {
      if (!signal.aborted) {
        setPartial([]);
        onFields({ ...edits.current });
        setError(e instanceof Error && e.message === "registration_layout_unknown"
          ? t("لم أتعرّف على ترتيب السطور. استخدم إحدى استمارتي المنصة، أو دوّر الصفحة أو قوّمها ثم أعد القراءة.",
              "Layout not recognized. Use a school form, rotate the page or straighten it and retry.")
          : t("تعذّرت قراءة الصفحة. أعد المحاولة أو أكمل التسجيل يدويًا.", "Reading failed. Retry or continue manually."));
        setExpanded(true);
      }
    } finally {
      if (!signal.aborted) finish();
    }
  };

  // The parent keys this review by the page digest and rotation. Do not
  // restart recognition on each correction, progress update or parent render.
  useEffect(() => {
    void read(page.image);
    return () => { active.current?.abort(); };
  }, [page.image]);

  const stop = () => {
    active.current?.abort();
    if (!result) {
      setPartial([]);
      onFields({ ...edits.current });
    }
    finish();
    setError(t("أوقفت القراءة. يمكنك إعادة المحاولة أو المتابعة يدويًا.", "Reading stopped. Retry or continue manually."));
  };
  const edit = (field: PaperField, text: string) => {
    edits.current[field] = text;
    onFields({ ...values, [field]: text });
  };
  const pickPoint = async (event: React.PointerEvent<HTMLImageElement>) => {
    if (locked || busy || !tool) return;
    const box = event.currentTarget.getBoundingClientRect();
    const p = { x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height };
    const next = [...points, p];
    if (next.length < (tool === "align" ? 4 : 2)) { setPoints(next); return; }
    const signal = start();
    setTool(null);
    setPoints([]);
    try {
      if (tool === "align") {
        const output = await alignPaper(image, next);
        if (signal.aborted) return;
        setAligned(output);
        changePhoto(null);
        await read(output, override, true);
      } else {
        const [a, b] = next;
        const crop = await cropPaperImage(image, { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y),
          width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) });
        if (!signal.aborted) changePhoto(crop);
      }
    } catch {
      if (!signal.aborted) setError(t("تعذر ضبط الصورة. أعد اختيار الزوايا.", "Check the corners and retry."));
    } finally {
      if (!signal.aborted) finish();
    }
  };
  const mode = override ?? result?.mode ?? (ar ? "handwriting" : "latin");
  // A cancelled retry or a missing line must not make a correction invisible
  // while leaving it available to the registration wizard.
  const fields = new Map((result?.candidates ?? partial).map(item => [item.field, item]));
  const withInk = (Object.keys(labels) as PaperField[]).filter(field =>
    fields.get(field)?.hasInk || (!busy && values[field] !== undefined));
  const filled = withInk.filter(field => formValue(field, values[field] ?? "")).length;
  // Highlight less certain spellings without adding another approval step.
  const checkSpelling = new Set(withInk.filter(field => {
    const item = fields.get(field);
    return !!item && !isContact(field) && item.confidence !== null && item.confidence < 96 &&
      !!values[field] && suggestedValue(item) === values[field];
  }));
  const needsReview = withInk.length - filled + checkSpelling.size;

  return <section aria-label={t("قراءة الاستمارة", "Form reader")} aria-busy={busy}
    className="space-y-4 rounded-xl border bg-white p-3 sm:p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-bold text-[#0B4738]">{t("البيانات المقروءة من الاستمارة", "Details read from the form")}</h3>
      {busy ? <Button type="button" variant="outline" size="sm" onClick={stop}>
        {t("إيقاف القراءة", "Stop reading")}</Button> :
        <Button type="button" variant="outline" size="sm" disabled={locked || !!tool}
          onClick={() => void read(image, override)}>{t("إعادة القراءة", "Read again")}</Button>}
    </div>
    {busy && <div role="status" className="space-y-2 text-sm">
      <p>{progress ? t("جارٍ قراءة الكتابة على جهازك", "Reading on this device") + " · " + progress.join("/") :
        t("جارٍ تحديد سطور الاستمارة…", "Locating form lines…")}</p>
      <progress className="block w-full accent-emerald-800" max={progress?.[1] ?? 1} value={progress?.[0]} />
    </div>}
    {error && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">{error}</p>}
    {result && <div role="status" className="space-y-1 text-sm">
      <p>{!withInk.length ? t("لم تظهر كتابة مضافة في خانات البيانات.", "No added writing detected in the fields.") :
        t("الحقول المعبّأة", "Filled fields") + " " + filled + " / " + withInk.length}
        {needsReview > 0 && <span className="text-amber-900"> · {t("بحاجة إلى مراجعة", "Needs review")} {needsReview}</span>}
      </p>
      <p className="text-slate-600">{t("قارن كل نتيجة بخط اليد وصحّحها هنا. ستُنقل القيم إلى التسجيل دفعة واحدة.",
        "Compare each result with the writing and correct it here. The values transfer together.")}</p>
      {result.candidates.some(c => c.unavailable) && <p className="text-amber-900">
        {t("تعذّر تشغيل القارئ لبعض الحقول. تحقّق من الاتصال لتحميل النموذج أو اكتب ما يظهر في الصورة.",
          "Some models were unavailable. Check your connection to load them or transcribe the image.")}
      </p>}
    </div>}
    {withInk.length > 0 && <div className="grid min-w-0 gap-3 md:grid-cols-2">
      {withInk.map(field => {
        const item = fields.get(field), label = labels[field][ar ? 0 : 1];
        const raw = values[field] ?? "";
        const valid = formValue(field, raw);
        const options = field === "guardianRelation" ? relations : field === "educationLevel" ? levels : null;
        const inputStyle = "min-w-0 w-full rounded-lg border bg-white p-2 text-base";
        return <article key={field} data-read-field={field} className={"min-w-0 space-y-2 rounded-xl border p-3 " +
          (valid && !checkSpelling.has(field) ? "border-slate-200" : "border-amber-300 bg-amber-50/60")}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-sm font-bold" htmlFor={"read-" + field}>{label}</label>
            {checkSpelling.has(field) && <span className="text-xs text-amber-900">
              {t("راجع التهجئة", "Check the spelling")}</span>}
            {!valid && <span className="text-xs text-amber-900">
              {raw ? t("راجع الصيغة", "Check format") : t("غير واضح", "Unclear")}</span>}
          </div>
          {url && item && <WritingPreview item={item} url={url} label={t("الأصل المكتوب", "Original writing") + " · " + label}
            width={aligned ? 210 : page.width} height={aligned ? 297 : page.height} />}
          {options ? <select id={"read-" + field} value={raw} className={inputStyle} disabled={locked || busy}
            onChange={e => edit(field, e.target.value)}>
            <option value="">{t("اختر القيمة", "Select")}</option>
            {Object.entries(options).map(([value, title]) =>
              <option key={value} value={value}>{title[ar ? 0 : 1]}</option>)}
          </select> : <input id={"read-" + field} className={inputStyle} type="text"
            autoComplete="off" dir={isContact(field) || mode === "latin" ? "ltr" : "rtl"}
            disabled={locked || busy} value={raw} maxLength={150}
            placeholder={field === "birthDate" || field === "startDate" ? "DD/MM/YYYY" :
              t("اكتب ما يظهر في الصورة", "Transcribe the image")}
            onChange={e => edit(field, e.target.value)} />}
        </article>;
      })}
    </div>}
    {photo && photoUrl && <div className="flex flex-wrap items-center gap-3 rounded-lg border p-3">
      <img src={photoUrl} alt={t("صورة التلميذ", "Student photo")} className="max-h-32 max-w-full rounded-md object-contain" />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={acceptedPhoto} disabled={locked || busy} onChange={e => {
          setAcceptedPhoto(e.target.checked);
          onPhoto(e.target.checked ? new File([photo], "student-photo.jpg", { type: "image/jpeg" }) : null);
        }} />{t("إرفاق هذه الصورة بملف التلميذ", "Attach this photo to the student's record")}
      </label>
    </div>}
    <div className="border-t pt-2">
      <button type="button" className="py-1 text-sm font-semibold text-[#0B4738] underline"
        aria-expanded={expanded} onClick={() => { setExpanded(!expanded); setTool(null); setPoints([]); }}>
        {expanded ? t("إخفاء الصفحة والإعدادات", "Hide page and settings") : t("عرض الصفحة وإعدادات القراءة", "Page and reading settings")}
      </button>
      {expanded && <div className="mt-3 grid gap-3 md:grid-cols-2">
        <div className="space-y-3">
          <label className="block text-sm font-semibold">{t("نوع الكتابة", "Writing style")}
            <select aria-label={t("نوع الكتابة", "Writing style")} className="mt-1 block w-full rounded-md border bg-white p-2" disabled={locked || busy || !!tool}
              value={mode} onChange={e => {
                const next = e.target.value as ReadingMode;
                setOverride(next);
                void read(image, next);
              }}>
              <option value="handwriting">{t("عربي بخط اليد", "Arabic handwriting")}</option>
              <option value="print">{t("عربي مطبوع", "Printed Arabic")}</option>
              <option value="latin">{t("حروف لاتينية", "Latin script")}</option>
            </select>
          </label>
          <div className="flex flex-wrap gap-2">
            {tool ? <Button type="button" variant="outline" onClick={() => { setPoints([]); setTool(null); }}>
              {t("إلغاء", "Cancel")}</Button> : <>
              <Button type="button" size="sm" variant="outline" disabled={busy || locked} onClick={() => {
                if (!aligned) { setTool("align"); return; }
                setAligned(null);
                changePhoto(null);
                void read(page.image, override, true);
              }}>{aligned ? t("العودة إلى الصورة الأصلية", "Use original image") :
                t("تقويم صورة مائلة", "Straighten photo")}</Button>
              <Button type="button" size="sm" variant="outline" disabled={busy || locked}
                onClick={() => setTool("photo")}>{t("قص صورة التلميذ", "Crop student photo")}</Button>
            </>}
          </div>
          {tool && <p role="status" className="text-sm">
            {tool === "align" ? t("المس زاوية الورقة", "Tap the paper corner") + " · " + corners[points.length] :
              t("المس زاويتين متقابلتين لصورة التلميذ.", "Tap opposite corners of the portrait.")}
          </p>}
        </div>
        <div className="relative mx-auto w-full max-w-[520px] self-start overflow-hidden border" dir="ltr">
          {url && <img src={url} alt={t("الصفحة الممسوحة", "Scanned page")} draggable={false}
            className={"block h-auto w-full " + (tool ? "cursor-crosshair" : "")}
            onPointerUp={tool ? pickPoint : undefined} />}
          {points.map((p, i) => <span key={i} className="pointer-events-none absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-emerald-700"
            style={{ left: p.x * 100 + "%", top: p.y * 100 + "%" }} />)}
        </div>
      </div>}
    </div>
  </section>;
}
