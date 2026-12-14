import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PacketPrint, loadCatchup } from "./PaperPacket";
import {
  archiveScan,
  scanSupplement,
  type ArchiveScan,
  type SupplementPage,
  type SupplementReading,
} from "@/lib/paper-catchup-scan";
import type { OpenPaperBatch } from "@/lib/paper-local-scan";
import { getSurahByNumber } from "@/lib/memorization";
import {
  paperCatchupCandidates,
  paperCatchupDays,
  paperCatchupMatches,
  type PaperCatchupContext,
  type PaperCatchupAttempt,
  type PaperCatchupCandidate,
} from "@/lib/paper-hifz-catchup";
import type { PaperSheet } from "@/lib/paper-followup";

type ReviewRow = { studentId: string; marks: { attendance: string }; catchup?: PaperCatchupAttempt[] };
type Props = {
  schoolId: string;
  school: string;
  batch: OpenPaperBatch | null;
  currentPage: number;
  scans: ArchiveScan[];
  setBusy: (busy: boolean) => void;
  onValidity: (ok: boolean) => void;
  onImport: (scans: ArchiveScan[], entries: SupplementReading["attempts"], remove?: number) => void;
  sheet: PaperSheet;
  rows: ReviewRow[] | null;
  disabled: boolean;
  ar: boolean;
  onChange: (studentId: string, attempts: PaperCatchupAttempt[]) => void;
};
const grades = [
  ["", "اختر التقييم", "Choose grade"],
  ["5", "ممتاز", "Excellent"],
  ["4", "جيد", "Good"],
  ["3", "حسن", "Fair"],
  ["2", "متوسط", "Average"],
  ["1", "يعيد", "Repeat"],
  ["fail", "لم يستظهر", "Not memorized"],
];
export default function PaperHifzCatchup({
  schoolId,
  school,
  sheet,
  rows,
  disabled,
  ar,
  onChange,
  batch,
  currentPage,
  scans,
  setBusy,
  onImport,
  onValidity,
}: Props) {
  const tr = (a: string, b: string) => (ar ? a : b);
  const [context, setContext] = useState<PaperCatchupContext | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [revision, setRevision] = useState(0);
  const [pages, setPages] = useState<SupplementPage[]>([]);
  const [notice, setNotice] = useState("");
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    if (!opened && !rows) return;
    let live = true;
    setState("loading");
    setContext(null);
    void loadCatchup(schoolId, sheet)
      .then(({ context, pages }) => {
        if (live) {
          setContext(context);
          setPages(pages);
          setState("ready");
        }
      })
      .catch(() => {
        if (live) setState("error");
      });
    return () => {
      live = false;
    };
  }, [schoolId, sheet.id, opened, Boolean(rows), revision]);
  const roster = useMemo(
    () =>
      sheet.roster.map((s) => ({ ...s, items: context ? paperCatchupCandidates(context, s.id, sheet.date) : [] })),
    [context, sheet],
  );
  const affected = roster.filter((s) => s.items.length);
  const current = scans.every((scan) =>
    pages.some((p) => scan.sheetId === sheet.id && scan.fingerprint === p.fingerprint && scan.page === p.page),
  );
  const valid =
    (!scans.length && !rows?.some((r) => r.catchup?.length)) ||
    (state === "ready" &&
      current &&
      !!rows?.every(
        (r) =>
          r.catchup?.every((a) => {
            if (!paperCatchupMatches(a, roster.find((s) => s.id === r.studentId)?.items ?? [])) return false;
            if (!a.scanPage) return true;
            const row = pages.find((p) => p.page === a.scanPage)?.rows[(a.scanRow ?? 0) - 1];
            return (
              scans.some((s) => s.page === a.scanPage) &&
              row?.studentId === r.studentId &&
              row.sourceId === a.sourceId &&
              a.start >= row.start &&
              a.end <= row.end
            );
          }) ?? true,
      ));
  useEffect(() => {
    onValidity(valid);
  }, [valid, onValidity]);
  async function read(files?: File[]) {
    if (disabled || !rows || !pages.length) return;
    setBusy(true);
    const next = scans.slice(),
      entries: SupplementReading["attempts"] = [];
    let ignored = 0,
      duplicate = 0,
      processed = 0;
    setNotice(tr("جارٍ قراءة الملحق…", "Reading supplement…"));
    const add = async (image: Blob) => {
      if (++processed > 30) throw Error("size");
      try {
        const { page, attempts, rotation } = await scanSupplement(image, pages);
        if (next.some((s) => s.page === page.page)) {
          duplicate++;
          return;
        }
        const scan = await archiveScan(image, rotation, page);
        next.push(scan);
        entries.push(...attempts);
      } catch (e) {
        if (e instanceof Error && e.message === "stale_page") throw e;
        ignored++;
      }
    };
    const pdf = async (source: OpenPaperBatch, skip = 0) => {
      for (let i = 1; i <= source.total; i++) if (i !== skip) await add((await source.render(i)).image);
    };
    try {
      if (files)
        for (const file of files) {
          if (file.size > 20 * 1024 * 1024) throw Error("size");
          if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
            const source = await (await import("@/lib/paper-local-scan")).openPaperBatch(file);
            try {
              await pdf(source);
            } finally {
              await source.close();
            }
          } else if (["image/jpeg", "image/png", "image/webp"].includes(file.type)) await add(file);
          else throw Error("file");
        }
      else if (batch) await pdf(batch, currentPage);
      if (next.length > 30 || next.reduce((n, s) => n + s.jpeg.length, 0) > 11_500_000) throw Error("size");
      if (next.length > scans.length) onImport(next, entries);
      setNotice(
        tr("مقاطع للمعاينة ", "Suggested passages ") +
          entries.length +
          tr(" · صفحات مكررة ", " · Duplicate pages ") +
          duplicate +
          tr(" · صفحات لم تُطابق ", " · Unmatched pages ") +
          ignored +
          (ignored
            ? tr(
                " — تحقّق من الصفحات وأعد رفع غير المقروء منها.",
                " — Check skipped pages and rescan unreadable ones.",
              )
            : ""),
      );
    } catch (e) {
      setNotice(
        e instanceof Error && e.message === "stale_page"
          ? tr(
              "تغيّرت المقاطع أو رمز الصفحة غير واضح. حدّث القائمة وطابق الورقة يدويًا.",
              "Passages changed or page code is unclear. Refresh and review manually.",
            )
          : tr(
              "تعذر فتح الملحق. تحقق من الحجم وعدد الصفحات ثم أعد المحاولة.",
              "Check the file size and page count, then retry.",
            ),
      );
    } finally {
      setBusy(false);
    }
  }
  const candidatesFor = (id: string) => roster.find((s) => s.id === id)?.items ?? [];
  const addAttempt = (row: ReviewRow, item: PaperCatchupCandidate, start: number, end: number) => {
    const a: PaperCatchupAttempt = {
      sourceKind: item.sourceKind,
      sourceId: item.sourceId,
      sourceDate: item.date,
      surah: item.surahNumber,
      start,
      end,
      mark: "",
      errors: 0,
      notes: "",
    };
    onChange(row.studentId, [...(row.catchup ?? []), a]);
  };
  const patch = (row: ReviewRow, i: number, p: Partial<PaperCatchupAttempt>) => {
    onChange(
      row.studentId,
      (row.catchup ?? []).map((a, n) => (n === i ? { ...a, ...p } : a)),
    );
  };
  return (
    <div className="space-y-3 rounded-xl border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold">{tr("ملحق المستدرك", "Catch-up supplement")}</h3>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={disabled || sheet.committed}
          onClick={() => (rows ? setRevision((v) => v + 1) : setOpened((v) => !v))}
        >
          {rows ? tr("تحديث المستدرك", "Refresh catch-up") : tr("عرض المستدرك", "Show catch-up")}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {tr(
          "اطبع الملحق ثم اقرأ الكشف الرئيسي أولًا. ارفع صور الملحق أو ملف PDF وراجع الآيات والتقييمات قبل الاعتماد. يمكن نقل نتائج الأوراق القديمة يدويًا.",
          "Print the supplement and scan the main sheet first. Upload supplement photos or a PDF and review the verses and grades. Older sheets can be transcribed manually.",
        )}
      </p>
      {(opened || rows) && (
        <>
          {state === "loading" && <p role="status">{tr("جارٍ تحميل المستدرك", "Loading catch-up")}</p>}
          {state === "error" && (
            <p role="alert">
              {tr("تعذر تحميل المستدرك.", "Unable to load catch-up.")}{" "}
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={disabled}
                onClick={() => setRevision((v) => v + 1)}
              >
                {tr("إعادة المحاولة", "Retry")}
              </Button>
            </p>
          )}
          {state === "ready" && (
            <>
              <p className="text-sm">
                {affected.length} {tr("تلميذ لديه مستدرك", "students with catch-up")} ·{" "}
                {affected.reduce((sum, s) => sum + paperCatchupDays(s.items), 0)} {tr("يوم حصة", "session days")}
              </p>
              <div className="flex flex-wrap gap-2">
                <PacketPrint
                  schoolId={schoolId}
                  school={school}
                  sheets={[sheet]}
                  ar={ar}
                  disabled={disabled || !affected.length}
                  onlySupplement
                />
                {!rows && (
                  <Button
                    variant="outline"
                    type="button"
                    disabled={disabled}
                    onClick={() => setRevision((v) => v + 1)}
                  >
                    {tr("تحديث المستدرك", "Refresh catch-up")}
                  </Button>
                )}
              </div>
              {rows && pages.length > 0 && (
                <div className="space-y-2 rounded-lg border bg-muted/20 p-3">
                  <label className="block text-sm font-semibold">
                    {tr("رفع صفحات المستدرك", "Upload supplement pages")}
                    <Input
                      type="file"
                      accept="application/pdf,image/jpeg,image/png,image/webp"
                      multiple
                      disabled={disabled || !current}
                      onChange={(e) => {
                        const files = Array.from(e.currentTarget.files ?? []);
                        e.currentTarget.value = "";
                        if (files.length) void read(files);
                      }}
                    />
                  </label>
                  {batch && batch.total > 1 && (
                    <Button
                      variant="outline"
                      type="button"
                      disabled={disabled || !current}
                      onClick={() => void read()}
                    >
                      {tr("قراءة الملاحق من الملف نفسه", "Read supplements from this PDF")}
                    </Button>
                  )}
                  <p className="text-sm">
                    {tr("صفحات الملحق المرفقة", "Attached supplement pages")} {scans.length} / {pages.length}
                  </p>
                  <p className="text-xs">
                    {tr(
                      "الأرقام مدعومة بالشكل 0–9. انقل الملاحظات يدويًا. راجع الأسطر الفارغة والأرقام قبل تأكيد الكشف.",
                      "Use digits 0–9. Transcribe notes manually. Check blank lines and digits before confirmation.",
                    )}
                  </p>
                  {notice && (
                    <p role="status" className="text-sm font-medium">
                      {notice}
                    </p>
                  )}
                </div>
              )}
              {!rows &&
                affected.map((s) => (
                  <div key={s.id} className="border-t pt-2 text-sm">
                    <b>
                      {s.name} — {paperCatchupDays(s.items)}
                    </b>
                    {s.items.map((item) => (
                      <p key={item.sourceId}>
                        {item.date} · {getSurahByNumber(item.surahNumber).name} ·{" "}
                        {item.remaining.map((r) => r.start + "–" + r.end).join(" / ")}
                      </p>
                    ))}
                  </div>
                ))}
            </>
          )}
          {rows &&
            scans.map((scan) => (
              <details key={scan.page} className="rounded-lg border p-2" open>
                <summary className="cursor-pointer text-sm font-medium">
                  {tr("صورة الملحق ", "Supplement scan ")}
                  {scan.page}
                </summary>
                <div className="max-h-80 overflow-auto">
                  <img
                    src={"data:image/jpeg;base64," + scan.jpeg}
                    alt={tr("صورة الملحق", "Supplement scan")}
                    className="w-full min-w-[840px]"
                  />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={disabled}
                  onClick={() => {
                    onImport(
                      scans.filter((s) => s.page !== scan.page),
                      [],
                      scan.page,
                    );
                    setNotice("");
                  }}
                >
                  {tr("إزالة الصفحة ونتائجها", "Remove page and its readings")}
                </Button>
              </details>
            ))}
          {rows && (
            <div className="space-y-3">
              <p className="text-sm">
                {tr(
                  "بعد قراءة الكشف الرئيسي، اختر فقط المقاطع التي قيّمها المعلم في الملحق الورقي. لا تضف نتيجة للغائب.",
                  "After reading the original sheet, select only passages assessed on the supplement. Do not assess absent students.",
                )}
              </p>
              {rows
                .filter((r) => r.catchup?.length || candidatesFor(r.studentId).length)
                .map((row) => {
                  const items = candidatesFor(row.studentId),
                    attempts = row.catchup ?? [],
                    eligible = ["present", "late"].includes(row.marks.attendance);
                  return (
                    <div key={row.studentId} className="space-y-2 rounded-lg border p-2">
                      <h4 className="font-bold">{sheet.roster.find((s) => s.id === row.studentId)?.name}</h4>
                      {eligible &&
                        state === "ready" &&
                        items.flatMap((item) =>
                          item.remaining.map((range) => (
                            <Button
                              key={item.sourceId + ":" + range.start + ":" + range.end}
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={
                                disabled ||
                                attempts.length >= 20 ||
                                attempts.some(
                                  (a) =>
                                    a.sourceId === item.sourceId && a.start === range.start && a.end === range.end,
                                )
                              }
                              onClick={() => addAttempt(row, item, range.start, range.end)}
                            >
                              {item.date} · {getSurahByNumber(item.surahNumber).name} {range.start}–{range.end}
                            </Button>
                          )),
                        )}
                      {attempts.map((attempt, i) => (
                        <div key={i} className="space-y-2 rounded border bg-muted/20 p-2">
                          <p className="text-sm">
                            {attempt.scanPage && (
                              <b>
                                {tr("الصفحة والسطر ", "Page and row ")}
                                {attempt.scanPage} / {attempt.scanRow} ·{" "}
                              </b>
                            )}
                            {attempt.sourceDate} · {getSurahByNumber(attempt.surah).name}
                          </p>
                          {(!eligible ||
                            !attempt.mark ||
                            attempt.errors < 0 ||
                            !current ||
                            (state === "ready" && !paperCatchupMatches(attempt, items))) && (
                            <p role="alert" className="text-xs text-destructive">
                              {tr(
                                "تأكد من الحضور والدرجة وحدود المقطع أو احذف النتيجة.",
                                "Review attendance, grade and verse bounds or remove the result.",
                              )}
                            </p>
                          )}
                          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                            <label className="text-xs">
                              {tr("من الآية", "From verse")}
                              <Input
                                type="number"
                                min={1}
                                value={attempt.start || ""}
                                disabled={disabled}
                                onChange={(e) => patch(row, i, { start: Number(e.target.value) })}
                              />
                            </label>
                            <label className="text-xs">
                              {tr("إلى الآية", "To verse")}
                              <Input
                                type="number"
                                min={1}
                                value={attempt.end || ""}
                                disabled={disabled}
                                onChange={(e) => patch(row, i, { end: Number(e.target.value) })}
                              />
                            </label>
                            <label className="text-xs">
                              {tr("التقييم", "Grade")}
                              <select
                                className="h-10 w-full rounded-md border bg-background"
                                value={attempt.mark}
                                disabled={disabled}
                                onChange={(e) => patch(row, i, { mark: e.target.value })}
                              >
                                {grades.map(([v, a, b]) => (
                                  <option key={v} value={v}>
                                    {tr(a, b)}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label className="text-xs">
                              {tr("الأخطاء", "Errors")}
                              <Input
                                type="number"
                                min={0}
                                max={100}
                                value={attempt.errors < 0 ? "" : attempt.errors}
                                disabled={disabled}
                                onChange={(e) =>
                                  patch(row, i, { errors: e.target.value === "" ? -1 : Number(e.target.value) })
                                }
                              />
                            </label>
                          </div>
                          <label className="text-xs">
                            {tr("ملاحظات", "Notes")}
                            <Input
                              maxLength={800}
                              value={attempt.notes}
                              disabled={disabled}
                              onChange={(e) => patch(row, i, { notes: e.target.value })}
                            />
                          </label>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={disabled}
                            onClick={() => {
                              onChange(
                                row.studentId,
                                attempts.filter((_, n) => n !== i),
                              );
                            }}
                          >
                            {tr("حذف النتيجة", "Remove result")}
                          </Button>
                        </div>
                      ))}
                    </div>
                  );
                })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
