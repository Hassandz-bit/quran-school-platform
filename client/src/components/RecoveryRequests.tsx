import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/contexts/LocaleContext";
import { type Plan, recovery } from "@/lib/recovery-cloud";

type Pending = {
  school: string;
  name: string;
  snapshot: string;
  created: string;
  actor: string;
  requested: string;
};
export function RecoveryRequests() {
  const { t, locale } = useLocale();
  const [items, setItems] = useState<Pending[]>([]);
  const [review, setReview] = useState<{ row: Pending; plan: Plan } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [status, setStatus] = useState("");
  async function refresh() {
    const { requests } = await recovery<{ requests: Pending[] }>(null, "queue");
    setItems(requests);
  }
  async function act(row?: Pending, action = "queue") {
    if (busy) return;
    setBusy(true);
    setStatus("");
    setConfirm(false);
    try {
      if (row && action === "review") {
        setReview(null);
        const plan = await recovery<Plan>(row.school, "review", { snapshot: row.snapshot });
        setReview({ row, plan });
        return;
      }
      if (row && review?.row === row) {
        if (action === "approve" && confirm && review.plan.eligible) {
          await recovery(row.school, "approve", {
            snapshot: row.snapshot,
            plan: review.plan.plan,
            confirm: row.snapshot,
          });
          setStatus(t("recovery.done"));
        } else if (action === "reject") {
          await recovery(row.school, "reject", { snapshot: row.snapshot });
          setStatus(t("recovery.rejected"));
        }
      }
      setReview(null);
      await refresh();
    } catch {
      setReview(null);
      setStatus(t("recovery.failure"));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void act();
  }, []);
  return (
    <section className="space-y-3 rounded-2xl border bg-white p-4 text-sm">
      <div className="flex items-center justify-between">
        <h2 className="font-bold">{t("recovery.queue")}</h2>
        <Button disabled={busy} size="sm" variant="outline" onClick={() => void act()}>
          {t("recovery.refresh")}
        </Button>
      </div>
      {status && <p role="status">{status}</p>}
      {busy ? <p>{t("recovery.wait")}</p> : !items.length && !status && <p>{t("recovery.none")}</p>}
      {items.map((row) => (
        <div key={row.snapshot} className="space-y-2 rounded-xl border p-3">
          <p>
            <strong>{row.name}</strong> · {row.actor} ·{" "}
            {new Date(row.created).toLocaleString(locale === "ar" ? "ar-DZ-u-nu-latn" : "en-GB")}
          </p>
          <p className="break-all font-mono text-xs">{row.snapshot}</p>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void act(row, "review")}>
            {t("recovery.compare")}
          </Button>
          {review?.row === row && (
            <div className="space-y-3">
              <p>
                {t("recovery.lost")} {review.plan.missing} · {t("recovery.missingFiles")}{" "}
                {review.plan.missingFiles} · {t("recovery.conflicts")} {review.plan.conflicts} ·{" "}
                {t("recovery.changedFiles")} {review.plan.changedFiles}
              </p>
              {review.plan.eligible
                ? (
                  <>
                    <p>{t("recovery.review")}</p>
                    <label className="flex gap-2">
                      <input
                        type="checkbox"
                        disabled={busy}
                        checked={confirm}
                        onChange={(e) => setConfirm(e.target.checked)}
                      />
                      {t("recovery.reviewcheck")}
                    </label>
                    <Button
                      className="h-auto whitespace-normal"
                      disabled={busy || !confirm}
                      onClick={() => void act(row, "approve")}
                    >
                      {t("recovery.approval")}
                    </Button>
                  </>
                )
                : <p role="alert">{t("recovery.stale")}</p>}
              <Button variant="outline" disabled={busy} onClick={() => void act(row, "reject")}>
                {t("recovery.reject")}
              </Button>
            </div>
          )}
        </div>
      ))}
    </section>
  );
}
