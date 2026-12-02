import { useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, ChevronLeft, ChevronRight, Highlighter, Loader2, X } from "lucide-react";
import warshPages from "@/data/warsh-mushaf-pages.json";

type AyahPolygon = [surahNumber: number, ayahNumber: number, path: string];
type AyahPolygonIndex = { pages: Record<string, AyahPolygon[]> };

let ayahPolygonPromise: Promise<AyahPolygonIndex> | null = null;

function loadAyahPolygonIndex(): Promise<AyahPolygonIndex> {
  ayahPolygonPromise ??= import("@/data/warsh-mushaf-ayah-polygons.json").then(
    module => module.default as unknown as AyahPolygonIndex
  );
  return ayahPolygonPromise;
}

type Props = {
  surahNumber: number;
  surahName: string;
  ayahStart: number;
  ayahEnd: number;
  rating: number;
  disabled?: boolean;
  compact?: boolean;
  studentName?: string;
};

const pageIndex = warshPages as {
  riwayah: string;
  totalPages: number;
  pages: Record<string, Record<string, number>>;
};
const TOTAL_PAGES = pageIndex.totalPages;
const PUBLIC_BASE_URL = "https://pub-f4dd42c19b884b97bccf077342520153.r2.dev";
const R2_OBJECT_PREFIX = "%D9%85%D8%B5%D8%AD%D9%81";

function isPageNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= TOTAL_PAGES;
}

function pageImageUrl(page: number): string {
  const fileName = `Ahzeb_01-60-page-${String(page).padStart(5, "0")}.jpg`;
  return `${PUBLIC_BASE_URL}/${R2_OBJECT_PREFIX}/${fileName}`;
}

export default function MushafPreviewButton({
  surahNumber, surahName, ayahStart, ayahEnd, rating, disabled = false,
  compact = false, studentName,
}: Props) {
  const [open, setOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageInput, setPageInput] = useState("1");
  const [loading, setLoading] = useState(false);
  const [imageError, setImageError] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const [ayahPolygonIndex, setAyahPolygonIndex] = useState<AyahPolygonIndex | null>(null);
  const [ayahPolygonError, setAyahPolygonError] = useState(false);
  const visitedPages = useRef(new Set<number>());
  const preloadedPages = useRef(new Set<number>());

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

  // Preserve the legacy five-point scale; a sixth persisted grade requires a coordinated migration.
  const ratingColor = ({ 1: "#DC2626", 2: "#EACC35", 3: "#86D68B", 4: "#16A34A", 5: "#14532D" } as Record<number, string>)[rating] ?? "#64748B";
  const [showHighlight, setShowHighlight] = useState(true);
  const ratingLabel = ({
    1: "يعيد",
    2: "متوسط الأداء",
    3: "حسن",
    4: "جيد",
    5: "ممتاز",
  } as Record<number, string>)[rating] ?? "غير محدد";
  const currentPageAyahs = ayahPolygonIndex?.pages[String(currentPage).padStart(3, "0")] ?? [];
  const selectedAyahPolygons = currentPageAyahs.filter(
    ([polygonSurah, polygonAyah]) =>
      polygonSurah === surahNumber && polygonAyah >= ayahStart && polygonAyah <= ayahEnd
  );

  const goToPage = (page: number) => {
    if (!Number.isInteger(page) || page < 1 || page > TOTAL_PAGES) return;
    if (page === currentPage && !imageError) {
      setPageInput(String(page));
      return;
    }
    setCurrentPage(page);
    setPageInput(String(page));
    setImageError(false);
    setLoading(true);
  };

  const openPreview = () => {
    if (!pageRange) return;
    goToPage(pageRange.first);
    setShowHighlight(true);
    setOpen(true);
  };

  useEffect(() => {
    if (!open || ayahPolygonIndex || ayahPolygonError) return;
    let active = true;
    loadAyahPolygonIndex()
      .then(index => { if (active) setAyahPolygonIndex(index); })
      .catch(() => { if (active) setAyahPolygonError(true); });
    return () => { active = false; };
  }, [open, ayahPolygonIndex, ayahPolygonError]);

  useEffect(() => {
    if (open) {
      setLoading(true);
      setImageError(false);
    }
  }, [currentPage, open]);

  useEffect(() => {
    if (!open) return;
    const neighbors = [currentPage - 1, currentPage + 1]
      .filter(page => page >= 1 && page <= TOTAL_PAGES);
    for (const page of neighbors) {
      if (preloadedPages.current.has(page) || visitedPages.current.has(page)) continue;
      preloadedPages.current.add(page);
      const image = new Image();
      image.decoding = "async";
      image.src = pageImageUrl(page);
    }
  }, [currentPage, open]);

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

  return (
    <>
      <button type="button" disabled={disabled || !validRange} onClick={openPreview}
        className={`inline-flex items-center justify-center gap-2 rounded-lg border font-bold disabled:cursor-not-allowed disabled:opacity-50 ${
          compact ? "min-h-10 w-full px-2 text-xs" : "min-h-10 px-3 text-sm"
        } ${
          rating <= 2
            ? "border-red-200 bg-red-50 text-red-800 hover:bg-red-100"
            : rating === 3
              ? "border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100"
              : "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
        }`}
        aria-label={`معاينة المصحف${studentName ? " للطالب " + studentName : ""}: سورة ${surahName} من الآية ${ayahStart} إلى ${ayahEnd}، التقييم ${ratingLabel}`}>
        <BookOpen size={compact ? 14 : 16} />معاينة المصحف:
      </button>
      {open && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-2 sm:p-4" role="presentation"
          onMouseDown={event => { if (event.target === event.currentTarget) setOpen(false); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="warsh-mushaf-preview-title"
            className="flex h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl" dir="rtl">
            <header className="flex shrink-0 items-start justify-between gap-3 border-b border-gray-200 p-3 sm:p-4">
              <div>
                <h2 id="warsh-mushaf-preview-title" className="flex items-center gap-2 text-lg font-bold text-[#0B4738]">
                  <BookOpen size={20} />مصحف ورش عن نافع — طريق الأزرق بتوسط البدل
                </h2>
                <p className="mt-1 text-xs text-gray-500">604 صفحة مستقلة · تُحمّل الصفحة المطلوبة فقط مع تهيئة الصفحات المجاورة</p>
              </div>
              <button type="button" onClick={() => setOpen(false)} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100" aria-label="إغلاق"><X size={20} /></button>
            </header>
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-3 py-2 sm:px-4">
              <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-amber-950">
                <Highlighter size={17} />
                <span>المقطع المحدد: سورة {surahName}، الآيات {ayahStart}–{ayahEnd}</span>
                <span className="rounded-full border border-current px-2 py-0.5 text-xs" style={{ color: ratingColor }}>
                  التقييم: {ratingLabel}
                </span>
              </div>
              {pageRange && <span className="text-xs font-semibold text-amber-900">
                صفحات المقطع: {pageRange.first === pageRange.last ? pageRange.first : pageRange.first + "–" + pageRange.last}
              </span>}
            </div>
            <div className="flex shrink-0 flex-wrap items-center justify-center gap-2 border-b border-gray-200 bg-white px-3 py-2">
              <button type="button" aria-pressed={showHighlight} onClick={() => setShowHighlight(v => !v)} className="rounded-lg border px-3 py-2 text-sm">{showHighlight ? "إخفاء التظليل" : "إظهار التظليل"}</button>
              <button type="button" onClick={() => goToPage(currentPage - 1)} disabled={currentPage <= 1}
                className="inline-flex min-h-9 items-center gap-1 rounded-lg border px-3 text-sm font-semibold disabled:opacity-40" aria-label="الصفحة السابقة">
                <ChevronRight size={17} />السابق
              </button>
              <label className="flex items-center gap-2 text-sm">
                <span className="font-semibold text-gray-700">الصفحة</span>
                <input type="number" min={1} max={TOTAL_PAGES} value={pageInput}
                  onChange={event => handlePageInput(event.target.value)}
                  onBlur={() => setPageInput(String(currentPage))}
                  onKeyDown={event => { if (event.key === "Enter") (event.currentTarget as HTMLInputElement).blur(); }}
                  className="h-9 w-20 rounded-md border border-gray-300 px-2 text-center" aria-label="الانتقال إلى صفحة محددة" />
                <span className="text-gray-500">من {TOTAL_PAGES}</span>
              </label>
              <button type="button" onClick={() => goToPage(currentPage + 1)} disabled={currentPage >= TOTAL_PAGES}
                className="inline-flex min-h-9 items-center gap-1 rounded-lg border px-3 text-sm font-semibold disabled:opacity-40" aria-label="الصفحة التالية">
                التالي<ChevronLeft size={17} />
              </button>
            </div>
            <div className="relative min-h-0 flex-1 overflow-auto bg-gray-100 p-2 sm:p-3">
              {loading && <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-white/90 text-sm text-gray-600">
                <Loader2 className="animate-spin" size={28} />جارٍ تحميل الصفحة {currentPage}...
              </div>}
              {imageError ? (
                <div className="flex min-h-full flex-col items-center justify-center gap-3 p-6 text-center" role="alert">
                  <BookOpen size={36} className="text-[#0B4738]" />
                  <p className="max-w-lg text-sm leading-6 text-gray-700">تعذر تحميل الصفحة {currentPage}. تحقق من الاتصال ثم أعد المحاولة.</p>
                  <button type="button" onClick={() => { setImageError(false); setLoading(true); setRetryNonce(value => value + 1); }}
                    className="rounded-lg bg-[#0B4738] px-4 py-2 text-sm font-bold text-white">إعادة المحاولة</button>
                </div>
              ) : (
                <div className="relative mx-auto w-fit">
                  <img key={currentPage + "-" + retryNonce} src={pageImageUrl(currentPage)}
                    alt={"صفحة " + currentPage + " من مصحف ورش عن نافع بطريق الأزرق بتوسط البدل"}
                    loading="eager" decoding="async" fetchPriority="high"
                    onLoad={handleImageLoad} onError={handleImageError}
                    className="mx-auto block h-auto max-h-full max-w-full object-contain shadow-md"
                    style={{ width: "auto" }} />
                  {showHighlight && rating >= 1 && rating <= 5 && selectedAyahPolygons.length > 0 && (
                    <svg
                      aria-hidden="true"
                      className="pointer-events-none absolute z-[1]"
                      viewBox={currentPage <= 2 ? "0 0 235 235" : "0 0 345 550"}
                      preserveAspectRatio="none"
                      style={currentPage <= 2
                        ? { left: "17.8%", top: "26.9%", width: "65.4%", height: "54.8%" }
                        : { left: "3.2%", top: "3.1%", width: "93.5%", height: "91.7%" }}
                    >
                      {selectedAyahPolygons.map(([polygonSurah, polygonAyah, path]) => (
                        <path
                          key={polygonSurah + ":" + polygonAyah}
                          d={path}
                          fill={ratingColor}
                          fillOpacity={0.22}
                        />
                      ))}
                    </svg>
                  )}
                  {ayahPolygonError && (
                    <p className="absolute bottom-2 left-2 z-10 rounded-lg bg-white/95 px-3 py-2 text-xs font-semibold text-red-700 shadow">
                      تعذر تحميل بيانات تظليل الآيات؛ تُعرض الصفحة دون تظليل.
                    </p>
                  )}
                </div>
              )}
            </div>
            <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-gray-200 bg-white px-3 py-2 text-[11px] text-gray-500 sm:px-4">
              <span>الصفحة {currentPage} من {TOTAL_PAGES} · الصفحات التي شوهدت تُستفاد من تخزين المتصفح المؤقت</span>
              <span>رواية ورش عن نافع — طريق الأزرق — توسط البدل</span>
            </footer>
          </section>
        </div>
      )}
    </>
  );
}
