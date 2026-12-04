import { useEffect, useState } from "react";
import { parseWarshPage, warshPageUrl, type WarshPage } from "@/lib/warsh-page";

type Props = { page: number; surah: number; start: number; end: number; color: string; highlight: boolean };

export function AlignedWarshPage({ page, surah, start, end, color, highlight }: Props) {
  const [loaded, setLoaded] = useState<(WarshPage & { url: string }) | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let objectUrl: string | undefined;
    setLoaded(null);
    setReady(false);
    setError(false);
    void (async () => {
      try {
        const response = await fetch(warshPageUrl(page), { signal: controller.signal });
        if (!response.ok) throw new Error("Page unavailable");
        const source = await response.text();
        const parsed = parseWarshPage(source);
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(new Blob([source], { type: "image/svg+xml" }));
        setLoaded({ ...parsed, url: objectUrl });
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
    })();
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [page, attempt]);

  if (error) return <div role="alert" className="p-6 text-center">
    <p>تعذر تحميل صفحة التظليل. أعد المحاولة أو اختر المصحف الملون.</p>
    <button type="button" className="mt-3 rounded-lg border px-4 py-2" onClick={() => setAttempt(value => value + 1)}>إعادة المحاولة</button>
  </div>;

  return <div className="mx-auto w-full max-w-[700px]">
    {!ready && <p role="status" className="p-4 text-center">جارٍ تحميل الصفحة {page}...</p>}
    {loaded && <div className="relative bg-white shadow-md" style={{ aspectRatio: loaded.width / loaded.height }}>
      <img src={loaded.url} alt={`صفحة ${page} من مصحف ورش — مجمع الملك فهد`}
        className="block h-full w-full" onLoad={() => setReady(true)} onError={() => setError(true)} />
      {ready && highlight && <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full"
        viewBox={loaded.viewBox} preserveAspectRatio="xMidYMid meet">
        {loaded.ayahs.filter(ayah => ayah.surah === surah && ayah.ayah >= start && ayah.ayah <= end)
          .map((ayah, index) => <path key={`${ayah.surah}:${ayah.ayah}:${index}`} d={ayah.path} fill={color} fillOpacity={0.22} />)}
      </svg>}
    </div>}
    <p className="p-2 text-center text-xs text-gray-500">مصحف ورش — مجمع الملك فهد · <a href="https://github.com/AhmedAbuelenin/quran-svg-with-aya-clickable-layer" target="_blank" rel="noreferrer">مصدر الصفحات وإحداثيات الآيات</a></p>
  </div>;
}
