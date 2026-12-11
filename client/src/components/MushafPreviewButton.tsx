import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { useOverlayHistory } from "@/hooks/useNavigationHistory";
import { BookOpen, ChevronLeft, ChevronRight, Highlighter, Loader2, Minus, Pencil, RotateCcw, X } from "lucide-react";
import { getMemorizationRatingColor, getMemorizationRatingLabel } from "@/lib/memorization";
import warshPages from "@/data/warsh-mushaf-pages.json";

type Props = {
  surahNumber: number;
  surahName: string;
  ayahStart: number;
  ayahEnd: number;
  rating: number;
  disabled?: boolean;
  compact?: boolean;
  studentName?: string;
  annotationScope?: string;
  notes?: string;
  onNotesChange?: (value: string) => void;
};

type Point = [number, number];
type Stroke = { tool: "pen" | "line" | "marker"; color: string; points: Point[] };

const pageIndex = warshPages as {
  riwayah: string;
  totalPages: number;
  pages: Record<string, Record<string, number>>;
};
const TOTAL_PAGES = pageIndex.totalPages;
const PUBLIC_BASE_URL = "https://pub-f4dd42c19b884b97bccf077342520153.r2.dev";
const R2_OBJECT_PREFIX = "%D9%85%D8%B5%D8%AD%D9%81";
const COLORS = ["#0B4738", "#2563eb", "#dc2626", "#d97706", "#7c3aed"];

function isPageNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= TOTAL_PAGES;
}

function pageImageUrl(page: number): string {
  const fileName = `Ahzeb_01-60-page-${String(page).padStart(5, "0")}.jpg`;
  return `${PUBLIC_BASE_URL}/${R2_OBJECT_PREFIX}/${fileName}`;
}

export default function MushafPreviewButton({
  surahNumber, surahName, ayahStart, ayahEnd, rating, disabled = false,
  compact = false, studentName, annotationScope, notes, onNotesChange,
}: Props) {
  const [open, setOpen] = useState(false);
  useOverlayHistory(open,()=>setOpen(false));
  const [currentPage, setCurrentPage] = useState(1);
  const [pageInput, setPageInput] = useState("1");
  const [loading, setLoading] = useState(false);
  const [imageError, setImageError] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const [tool, setTool] = useState<Stroke["tool"]>("pen");
  const [color, setColor] = useState(COLORS[0]);
  const [strokesByPage, setStrokesByPage] = useState<Record<number, Stroke[]>>({});
  const [activeStroke, setActiveStroke] = useState<Stroke | null>(null);
  const activeStrokeRef = useRef<Stroke | null>(null);
  const drawingPointer = useRef<number | null>(null);
  const visitedPages = useRef(new Set<number>());
  const preloadedPages = useRef(new Set<number>());
  const canAnnotate = Boolean(onNotesChange);

  const pageRange = useMemo(() => {
    const surahPages = pageIndex.pages[String(surahNumber)];
    if (!surahPages) return null;
    const first = surahPages[String(ayahStart)];
    const last = surahPages[String(ayahEnd)];
    return isPageNumber(first) && isPageNumber(last) && first <= last
      ? { first, last }
      : null;
  }, [surahNumber, ayahStart, ayahEnd]);

  const validRange =
    Number.isInteger(surahNumber) && surahNumber >= 1 && surahNumber <= 114 &&
    Number.isInteger(ayahStart) && Number.isInteger(ayahEnd) &&
    ayahStart >= 1 && ayahEnd >= ayahStart && Boolean(pageRange);
  const ratingColor = getMemorizationRatingColor(rating);
  const ratingLabel = getMemorizationRatingLabel(rating);

  const goToPage = (page: number) => {
    if (!Number.isInteger(page) || page < 1 || page > TOTAL_PAGES) return;
    if (page === currentPage && !imageError) {
      setPageInput(String(page));
      return;
    }
    drawingPointer.current = null;
    activeStrokeRef.current = null;
    setActiveStroke(null);
    setCurrentPage(page);
    setPageInput(String(page));
    setImageError(false);
    setLoading(true);
  };

  const openPreview = () => {
    if (!pageRange) return;
    setStrokesByPage({});
    activeStrokeRef.current = null;
    drawingPointer.current = null;
    setActiveStroke(null);
    goToPage(pageRange.first);
    setOpen(true);
  };

  useEffect(() => {
    setOpen(false);
    setStrokesByPage({});
  }, [annotationScope, surahNumber, ayahStart, ayahEnd]);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    setImageError(false);
  }, [currentPage, open]);

  useEffect(() => {
    if (!open) return;
    for (const page of [currentPage - 1, currentPage + 1]) {
      if (page < 1 || page > TOTAL_PAGES || preloadedPages.current.has(page) || visitedPages.current.has(page)) continue;
      preloadedPages.current.add(page);
      const image = new Image();
      image.decoding = "async";
      image.src = pageImageUrl(page);
    }
  }, [currentPage, open]);

  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.querySelector<HTMLButtonElement>("[data-mushaf-close]")?.focus();
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", closeOnEscape);
    return () => { document.body.style.overflow = previousOverflow; document.removeEventListener("keydown", closeOnEscape); previousFocus?.focus(); };
  }, [open]);

  const handleImageLoad = () => {
    visitedPages.current.add(currentPage);
    setLoading(false);
    setImageError(false);
  };

  const handleImageError = () => {
    setLoading(false);
    setImageError(true);
  };

  const handlePageInput = (value: string) => {
    setPageInput(value);
    if (!/^\d{1,3}$/.test(value)) return;
    const page = Number(value);
    if (page >= 1 && page <= TOTAL_PAGES) goToPage(page);
  };

  // Drawing coordinates are relative to the displayed colored page.
  const pointerPoint = (event: PointerEvent<SVGSVGElement>): Point => {
    const bounds = event.currentTarget.getBoundingClientRect();
    return [Math.max(0, Math.min(1000, (event.clientX - bounds.left) / bounds.width * 1000)),
      Math.max(0, Math.min(1000, (event.clientY - bounds.top) / bounds.height * 1000))];
  };
  const beginStroke = (event: PointerEvent<SVGSVGElement>) => {
    if (drawingPointer.current !== null) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drawingPointer.current = event.pointerId;
    activeStrokeRef.current = { tool, color, points: [pointerPoint(event)] };
    setActiveStroke(activeStrokeRef.current);
  };
  const moveStroke = (event: PointerEvent<SVGSVGElement>) => {
    if (drawingPointer.current !== event.pointerId) return;
    const point = pointerPoint(event);
    const previous = activeStrokeRef.current;
    if (!previous) return;
    activeStrokeRef.current = { ...previous, points: previous.tool === "line" ? [previous.points[0], point] : [...previous.points, point] };
    setActiveStroke(activeStrokeRef.current);
  };
  const finishStroke = (event: PointerEvent<SVGSVGElement>) => {
    if (drawingPointer.current !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    drawingPointer.current = null;
    const completed = activeStrokeRef.current;
    activeStrokeRef.current = null;
    if (completed) setStrokesByPage(current => ({ ...current, [currentPage]: [...(current[currentPage] ?? []), completed] }));
    setActiveStroke(null);
  };
  const addNoteTag = (tag: string) => {
    if (!onNotesChange) return;
    const next = [notes?.trim(), tag].filter(Boolean).join(" · ");
    if (next.length <= 1000) onNotesChange(next);
  };
  const renderStroke = (stroke: Stroke, index: number) => {
    const points = stroke.points.length === 1 ? [...stroke.points, stroke.points[0]] : stroke.points;
    return <polyline key={index} points={points.map(point => point.join(",")).join(" ")}
      fill="none" stroke={stroke.color} strokeWidth={stroke.tool === "marker" ? 34 : 5}
      opacity={stroke.tool === "marker" ? 0.3 : 0.95} strokeLinecap="round" strokeLinejoin="round" />;
  };

  return <>
    <button type="button" disabled={disabled || !validRange} onClick={openPreview}
      className={`inline-flex max-w-full min-w-0 items-center justify-center gap-1.5 rounded-lg border font-bold disabled:cursor-not-allowed disabled:opacity-50 ${
        compact ? "min-h-10 w-full px-2 text-xs" : "min-h-10 px-3 text-sm"
      } ${rating === 1 ? "border-red-200 bg-red-50 text-red-800 hover:bg-red-100" :
        rating === 2 || rating === 3 ? "border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100" :
          "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"}`}
      aria-label={`معاينة المصحف${studentName ? " للطالب " + studentName : ""}: سورة ${surahName} من الآية ${ayahStart} إلى ${ayahEnd}، التقييم ${ratingLabel}`}>
      <BookOpen className="shrink-0" size={compact ? 14 : 16} /><span className="break-words">معاينة المصحف</span>
    </button>
    {open && createPortal(<div className="fixed inset-0 z-[1000] pointer-events-auto flex items-center justify-center bg-[#071b17]/85 sm:p-2" role="presentation"
      onMouseDown={event => { if (event.target === event.currentTarget) setOpen(false); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="warsh-mushaf-preview-title"
        className="quranos-mobile-mushaf flex h-[100dvh] w-full min-w-0 flex-col overflow-hidden bg-[#f8f6ee] sm:h-[98dvh] sm:w-[99vw] sm:rounded-2xl sm:border sm:border-white/20 sm:shadow-2xl" dir="rtl">
        <header className="flex shrink-0 items-center justify-between gap-2 border-b border-emerald-900/10 bg-[#0B4738] px-3 py-1.5 text-white">
          <div className="min-w-0">
            <h2 id="warsh-mushaf-preview-title" className="flex items-center gap-1.5 text-sm leading-snug font-bold sm:text-lg"><BookOpen className="shrink-0" size={17} />مصحف ورش · توسط البدل</h2>
            <p className="break-words text-xs leading-snug text-emerald-100">سورة {surahName}، الآيات {ayahStart}–{ayahEnd}{studentName ? ` · ${studentName}` : ""}</p>
          </div>
          <button type="button" onClick={() => setOpen(false)} className="grid size-11 shrink-0 place-items-center rounded-lg hover:bg-white/15" data-mushaf-close aria-label="إغلاق"><X size={21} /></button>
        </header>
        <div className="flex shrink-0 flex-wrap items-center justify-center gap-1.5 border-b border-amber-200 bg-amber-50 px-2 py-1 text-xs sm:text-sm">
          <span className="rounded-full border px-2 py-1 font-bold" style={{ color: ratingColor, borderColor: ratingColor }}>التقييم: {ratingLabel}</span>
          {pageRange && <span className="text-xs text-amber-950">صفحات المقطع: {pageRange.first === pageRange.last ? pageRange.first : `${pageRange.first}–${pageRange.last}`}</span>}
          <button type="button" onClick={() => goToPage(currentPage - 1)} disabled={currentPage <= 1}
            className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-lg border bg-white px-2 font-semibold disabled:opacity-40" aria-label="الصفحة السابقة"><ChevronRight size={16} />السابق</button>
          <label className="flex items-center gap-1 font-semibold">صفحة
            <input type="number" min={1} max={TOTAL_PAGES} value={pageInput} onChange={event => handlePageInput(event.target.value)}
              onBlur={() => setPageInput(String(currentPage))}
              onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }}
              className="h-10 w-14 rounded-lg border px-1 text-center" aria-label="الانتقال إلى صفحة محددة" />من {TOTAL_PAGES}
          </label>
          <button type="button" onClick={() => goToPage(currentPage + 1)} disabled={currentPage >= TOTAL_PAGES}
            className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-lg border bg-white px-2 font-semibold disabled:opacity-40" aria-label="الصفحة التالية">التالي<ChevronLeft size={16} /></button>
        </div>
        <div className={`grid min-h-0 flex-1 gap-2 p-2 lg:p-3 ${canAnnotate ? "overflow-auto lg:overflow-hidden lg:grid-cols-[minmax(175px,1fr)_minmax(0,3fr)_minmax(175px,1fr)]" : "grid-cols-1 grid-rows-[minmax(0,1fr)] overflow-hidden"}`}>
          {canAnnotate && <aside className="order-2 flex min-h-40 flex-col rounded-xl border border-emerald-900/10 bg-white p-3 lg:order-1 lg:min-h-0" aria-label="حاشية الملاحظات اليمنى">
            <h3 className="font-bold text-[#0B4738]">ملاحظات التسميع</h3>
            <p className="mb-3 text-xs text-gray-500">تُضاف إلى سجل الطالب عند حفظ الجلسة.</p>
            <textarea value={notes ?? ""} onChange={event => onNotesChange?.(event.target.value)} maxLength={1000}
              placeholder="مواضع الخطأ، الأداء، وما يحتاج إلى مراجعة…"
              className="min-h-36 flex-1 resize-none rounded-lg border border-emerald-900/15 bg-[#fbfaf6] p-3 text-sm leading-7 outline-none focus:border-emerald-700" aria-label="ملاحظات المعلم في المصحف" />
            <span className="mt-2 text-left text-xs text-gray-500">{(notes ?? "").length}/1000</span>
          </aside>}
          <main className={`relative order-1 flex min-w-0 items-center justify-center rounded-xl border border-amber-900/10 bg-[#e9e4d7] p-1 lg:order-2 ${canAnnotate ? "min-h-[50vh] overflow-auto lg:min-h-0" : "quranos-mushaf-reader min-h-0 overflow-hidden"}`} aria-label="صفحة المصحف الملون">
            {loading && <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-white/90 text-sm text-gray-600"><Loader2 className="animate-spin" size={28} />جارٍ تحميل الصفحة {currentPage}...</div>}
            {imageError ? <div className="flex flex-col items-center gap-3 p-6 text-center" role="alert">
              <BookOpen size={36} className="text-[#0B4738]" />
              <p className="text-sm">تعذر تحميل الصفحة {currentPage}. تحقق من الاتصال ثم أعد المحاولة.</p>
              <button type="button" onClick={() => { setImageError(false); setLoading(true); setRetryNonce(value => value + 1); }} className="rounded-lg bg-[#0B4738] px-4 py-2 text-sm font-bold text-white">إعادة المحاولة</button>
            </div> : <div className="relative mx-auto w-fit max-w-full max-h-full">
              <img key={currentPage + "-" + retryNonce} src={pageImageUrl(currentPage)}
                alt={`صفحة ${currentPage} من مصحف ورش عن نافع الملون بتوسط البدل`}
                loading="eager" decoding="async" fetchPriority="high" onLoad={handleImageLoad} onError={handleImageError}
                className={`mx-auto block h-auto max-w-full object-contain shadow-lg ${canAnnotate ? "lg:max-h-[75dvh]" : ""}`} />
              {canAnnotate && !loading && <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-label="لوحة الكتابة على المصحف"
                className="absolute inset-0 h-full w-full cursor-crosshair touch-none"
                onPointerDown={beginStroke} onPointerMove={moveStroke} onPointerUp={finishStroke} onPointerCancel={finishStroke}>
                {(strokesByPage[currentPage] ?? []).map(renderStroke)}
                {activeStroke && renderStroke(activeStroke, -1)}
              </svg>}
            </div>}
          </main>
          {canAnnotate && <aside className="order-3 flex min-h-40 flex-col gap-3 rounded-xl border border-emerald-900/10 bg-white p-3 lg:min-h-0" aria-label="حاشية أدوات المعلم اليسرى">
            <div><h3 className="font-bold text-[#0B4738]">أدوات المعلم</h3><p className="text-xs text-gray-500">ارسم فوق الصفحة بالقلم أو باللمس.</p></div>
            <div className="grid grid-cols-3 gap-1.5">
              {([ ["pen", "قلم", Pencil], ["line", "خط", Minus], ["marker", "تحديد", Highlighter] ] as const).map(([value, label, Icon]) =>
                <button key={value} type="button" aria-pressed={tool === value} onClick={() => setTool(value)}
                  className={`flex min-h-12 flex-col items-center justify-center rounded-lg border text-xs font-bold ${tool === value ? "border-emerald-700 bg-emerald-50 text-emerald-900" : "text-gray-600"}`}><Icon size={17} />{label}</button>)}
            </div>
            <div><p className="mb-2 text-xs font-bold text-gray-600">لون القلم</p><div className="flex flex-wrap gap-2">{COLORS.map(value =>
              <button key={value} type="button" onClick={() => setColor(value)} aria-label={`لون ${value}`} aria-pressed={color === value}
                className={`h-8 w-8 rounded-full border-2 ${color === value ? "ring-2 ring-emerald-700 ring-offset-2" : "border-white"}`} style={{ backgroundColor: value }} />)}</div></div>
            <button type="button" onClick={() => setStrokesByPage(current => ({ ...current, [currentPage]: (current[currentPage] ?? []).slice(0, -1) }))}
              disabled={!strokesByPage[currentPage]?.length} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border text-sm disabled:opacity-40"><RotateCcw size={16} />تراجع عن آخر رسم</button>
            <div className="border-t pt-3"><p className="mb-2 text-xs font-bold text-gray-600">إضافة سريعة للملاحظات</p><div className="flex flex-wrap gap-1.5">{["يحتاج مراجعة", "خطأ في التجويد", "إعادة التسميع"].map(tag =>
              <button key={tag} type="button" onClick={() => addNoteTag(tag)} className="rounded-full border border-amber-300 bg-amber-50 px-2 py-1 text-xs text-amber-950">+ {tag}</button>)}</div></div>
            <p className="mt-auto rounded-lg bg-amber-50 p-2 text-xs leading-5 text-amber-900">الرسوم على الصفحة مؤقتة لهذه المعاينة؛ الملاحظات المكتوبة تُحفظ عند حفظ السجل.</p>
          </aside>}
        </div>
        {!canAnnotate && notes?.trim() && <details className="max-h-[25dvh] shrink-0 overflow-auto border-t bg-white px-3 py-1 text-sm"><summary className="cursor-pointer font-bold">مواضع التركيز والملاحظات</summary><p className="whitespace-pre-wrap break-words py-2">{notes}</p></details>}
        <footer className="flex shrink-0 flex-wrap justify-between gap-1 border-t border-emerald-900/10 bg-white px-3 py-1 text-xs text-gray-500">
          <span>الصفحة {currentPage} من {TOTAL_PAGES}</span><span className="hidden sm:inline">مصحف التجويد الملون · ورش عن نافع · طريق الأزرق · توسط البدل</span>
        </footer>
      </section>
    </div>, document.body)}
  </>;
}
