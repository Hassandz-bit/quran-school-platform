import { useState } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/button";
import { getSupabaseClient } from "@/lib/supabase";
import { checkedJpeg, supplementPages } from "@/lib/paper-catchup-scan";
import type { PaperSheet } from "@/lib/paper-followup";
import type { PaperCatchupContext } from "@/lib/paper-hifz-catchup";
import PaperFollowupForm from "./PaperFollowupForm";
import PaperCatchupForm from "./PaperCatchupForm";

export async function loadCatchup(schoolId: string, sheet: PaperSheet) {
  const { data, error } = await getSupabaseClient().rpc("get_paper_hifz_catchup_context", {
    target_school_id: schoolId,
    target_sheet_id: sheet.id,
  });
  if (
    error ||
    !data ||
    !Array.isArray(data.records) ||
    !Array.isArray(data.absences) ||
    !Array.isArray(data.targets)
  )
    throw Error("context");
  const context = data as PaperCatchupContext;
  return { context, pages: await supplementPages(sheet, context) };
}

type Props = {
  schoolId: string;
  school: string;
  sheets: PaperSheet[];
  ar: boolean;
  disabled: boolean;
  onlySupplement?: boolean;
};
export function PacketPrint({ schoolId, school, sheets, ar, disabled, onlySupplement }: Props) {
  const [loading, setLoading] = useState(false),
    [failed, setFailed] = useState(false);
  const print = async () => {
    const popup = window.open("", "_blank");
    if (!popup) {
      setFailed(true);
      return;
    }
    popup.opener = null;
    setLoading(true);
    setFailed(false);
    try {
      const doc = popup.document;
      doc.title = "QuranOS — H1";
      doc.body.textContent = ar ? "جارٍ تجهيز الكشوف…" : "Preparing sheets…";
      const style = doc.createElement("style");
      style.textContent =
        "@page{size:A4 landscape;margin:7mm}body{margin:0;background:white}svg{display:block;width:auto;height:194mm;max-width:100%;margin:0 auto;break-after:page;break-inside:avoid}svg:last-child{break-after:auto}";
      doc.head.append(style);
      const forms: React.ReactElement[] = [];
      for (const sheet of sheets) {
        if (!onlySupplement) forms.push(<PaperFollowupForm key={sheet.id} sheet={sheet} schoolName={school} />);
        if (sheet.committed) continue;
        const { pages } = await loadCatchup(schoolId, sheet);
        for (const page of pages)
          forms.push(
            <PaperCatchupForm
              key={sheet.id + page.page}
              sheet={sheet}
              page={page}
              school={school}
              total={pages.length}
            />,
          );
      }
      if (!forms.length || popup.closed) throw Error("packet");
      const container = document.createElement("div"),
        root = createRoot(container);
      try {
        flushSync(() => root.render(<>{forms}</>));
        doc.body.replaceChildren(
          ...Array.from(container.querySelectorAll("svg"), (node) => doc.importNode(node, true)),
        );
      } finally {
        root.unmount();
      }
      await doc.fonts.ready;
      popup.focus();
      popup.print();
    } catch {
      popup.close();
      setFailed(true);
    } finally {
      setLoading(false);
    }
  };
  return (
    <>
      <Button variant="outline" type="button" disabled={loading || disabled} onClick={() => void print()}>
        {loading
          ? ar
            ? "جارٍ التجهيز…"
            : "Preparing…"
          : onlySupplement
            ? ar
              ? "طباعة ملحق المستدرك"
              : "Print catch-up supplement"
            : ar
              ? "طباعة الكشوف مع المستدرك"
              : "Print sheets with catch-up"}
      </Button>
      {failed && (
        <p role="alert">
          {ar
            ? "تعذر تجهيز الملحق. حدّث المستدرك وتحقق من السماح بالطباعة."
            : "Unable to prepare supplements. Refresh and allow pop-ups."}
        </p>
      )}
    </>
  );
}
export function PacketDownloads({ sheet, schoolId, ar }: { sheet: PaperSheet; schoolId: string; ar: boolean }) {
  const [failed, setFailed] = useState(false);
  async function download(page: number, digest: string) {
    setFailed(false);
    try {
      const { data, error } = await getSupabaseClient().rpc("get_paper_hifz_scan", {
        target_school_id: schoolId,
        target_sheet_id: sheet.id,
        target_page: page,
      });
      if (error || !data || data.digest !== digest) throw Error("archive");
      const url = URL.createObjectURL(await checkedJpeg(data));
      const link = document.createElement("a");
      link.href = url;
      link.download = "QuranOS-" + sheet.date + "-" + sheet.page + "-" + page + ".jpg";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch {
      setFailed(true);
    }
  }
  return (
    <div className="flex flex-wrap gap-2">
      {sheet.result?.scans?.map((s) => (
        <Button
          key={s.page}
          type="button"
          size="sm"
          variant="outline"
          onClick={() => void download(s.page, s.digest)}
        >
          {s.page
            ? (ar ? "تنزيل ملحق المستدرك " : "Download supplement ") + s.page
            : ar
              ? "تنزيل النسخة المؤرشفة"
              : "Download archived scan"}
        </Button>
      ))}
      {failed && <p role="alert">{ar ? "تعذر التحقق من النسخة المؤرشفة." : "Could not verify archived scan."}</p>}
    </div>
  );
}
