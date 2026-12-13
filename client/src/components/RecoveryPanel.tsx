import { useEffect, useRef, useState } from "react";
import { Archive, CloudDownload, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useLocale } from "@/contexts/LocaleContext";
import { downloadArchive, type Plan, recovery } from "@/lib/recovery-cloud";
import type { SchoolBackupSnapshot } from "@/lib/school-backups";

type Props = {
  school: string;
  items: SchoolBackupSnapshot[];
  refresh: () => Promise<void>;
  historyError: boolean;
};
export function RecoveryPanel({ school, items, refresh, historyError }: Props) {
  const { t, locale } = useLocale();
  const [daily, setDaily] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [selected, setSelected] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [plan, setPlan] = useState<Plan | null>(null);
  const alive = useRef(false);
  const lock = useRef(false);
  const op = useRef("");
  useEffect(() => {
    alive.current = true;
    recovery<{ daily: boolean }>(school, "settings").then((data) => {
      if (alive.current) setDaily(data.daily);
    }).catch(() => {
      if (alive.current) setError(t("recovery.unavailable"));
    });
    return () => {
      alive.current = false;
    };
  }, [school]);
  function clear() {
    setSelected("");
    setPassword("");
    setConfirm("");
    setPlan(null);
  }
  async function run(work: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await work();
    } catch (err) {
      const code = err instanceof Error ? err.message : "";
      setError(
        code === "recovery_rate_limit"
          ? t("recovery.limit")
          : code === "recovery_file_missing"
          ? t("recovery.missing")
          : code === "recovery_dataset_limit"
          ? t("recovery.size")
          : code === "recovery_stale"
          ? t("recovery.retry")
          : t("recovery.failure"),
      );
    } finally {
      lock.current = false;
      setBusy(false);
      if (alive.current) void refresh();
    }
  }
  const visible = items.filter((x) => x.format_version === 2);
  const date = (v: string) =>
    new Date(v).toLocaleString(locale === "ar" ? "ar-DZ-u-nu-latn" : "en-GB", {
      dateStyle: "medium",
      timeStyle: "short",
    });
  return (
    <section className="space-y-4 rounded-3xl border bg-white p-5 shadow-sm sm:p-6">
      <h2 className="flex items-center gap-2 text-lg font-bold text-[#173B2D]">
        <Archive size={21} />
        {t("recovery.cloud")}
      </h2>
      <p className="text-sm leading-6">{t("recovery.scope")}</p>
      <p className="text-sm leading-6 text-gray-600">{t("recovery.retention")}</p>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <label className="flex gap-2 text-sm font-medium">
          <input
            type="checkbox"
            disabled={busy || daily === null}
            checked={daily === true}
            onChange={(e) => {
              const next = e.target.checked;
              void run(async () => {
                const x = await recovery<{ daily: boolean }>(school, "settings", { daily: next });
                setDaily(x.daily);
              });
            }}
          />
          {t("recovery.daily")}
        </label>
        <Button
          disabled={busy || daily === null}
          onClick={() =>
            void run(async () => {
              clear();
              op.current ||= crypto.randomUUID();
              const result = await recovery<{ status: string }>(school, "create", {
                snapshot: op.current,
              });
              op.current = "";
              if (result.status !== "ready") throw Error("recovery_failed");
              setMessage(t("recovery.ready"));
            })}
        >
          {t("recovery.create")}
        </Button>
      </div>
      <div className="flex items-center justify-between gap-2 border-t pt-3">
        <h3 className="font-semibold">{t("backup.history")}</h3>
        <Button
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              clear();
              const s = await recovery<{ daily: boolean }>(school, "settings");
              setDaily(s.daily);
            })}
        >
          <RefreshCw size={15} />
          {t("recovery.refresh")}
        </Button>
      </div>
      {busy && <p role="status">{t("recovery.wait")}</p>}
      {message && <p role="status" className="text-sm text-green-800">{message}</p>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {!historyError && !visible.length && <p className="text-sm text-gray-500">{t("backup.empty")}</p>}
      {visible.map((item) => {
        const expired = item.status === "expired" ||
          item.status === "ready" &&
            Boolean(item.expires_at && Date.parse(item.expires_at) <= Date.now());
        const ready = item.status === "ready" && !expired;
        const snapshot = item.id;
        const status = expired
          ? t("recovery.expired")
          : ready
          ? t("backup.ready")
          : item.status === "failed"
          ? t("backup.failed")
          : t("backup.generating");
        return (
          <div key={snapshot} className="space-y-3 rounded-xl border p-4 text-sm">
            <div className="flex flex-wrap justify-between gap-2">
              <strong>{t(`recovery.${item.backup_kind}`)} · {status}</strong>
              <span>{date(item.created_at)}</span>
            </div>
            {item.checksum_sha256 && (
              <details>
                <summary className="cursor-pointer">{t("backup.checksum")}</summary>
                <code dir="ltr" className="block select-all break-all text-xs">
                  {item.checksum_sha256}
                </code>
              </details>
            )}
            {ready && (
              <>
                <div className="flex flex-wrap gap-4 text-gray-600">
                  <span>{t("recovery.files")} {item.record_counts?.files ?? 0}</span>
                  <span dir="ltr">{((item.byte_size ?? 0) / 1048576).toFixed(2)} MiB</span>
                  {item.expires_at && <span>{t("recovery.until")} {date(item.expires_at)}</span>}
                </div>
                <div className="flex flex-wrap gap-2">
                  {item.includes_documents && (
                    <Button
                      size="sm"
                      disabled={busy}
                      onClick={() => {
                        clear();
                        setSelected(snapshot);
                        setMessage("");
                        setError("");
                      }}
                    >
                      <CloudDownload size={16} />
                      {t("recovery.cloudFile")}
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        clear();
                        const result = await recovery<Plan>(school, "inspect", { snapshot });
                        setPlan(result);
                        setSelected(snapshot);
                      })}
                  >
                    {t("recovery.compare")}
                  </Button>
                </div>
              </>
            )}
            {selected === snapshot && ready && (plan
              ? (
                <div className="space-y-3 rounded-xl bg-slate-50 p-3">
                  <p>{t("recovery.inspect")}</p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <span>{t("recovery.lost")} {plan.missing}</span>
                    <span>{t("recovery.conflicts")} {plan.conflicts}</span>
                    <span>{t("recovery.extra")} {plan.additional}</span>
                    <span>{t("recovery.missingFiles")} {plan.missingFiles}</span>
                    <span>{t("recovery.changedFiles")} {plan.changedFiles}</span>
                  </div>
                  <p>
                    {plan.eligible
                      ? t("recovery.review")
                      : plan.conflicts || plan.protectedMissing || plan.changedFiles
                      ? t("recovery.blocked")
                      : t("recovery.same")}
                  </p>
                  {plan.eligible && (
                    <Button
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          const result = await recovery<{ state?: string; event?: string }>(
                            school,
                            "request",
                            { snapshot, plan: plan.plan },
                          );
                          if (result.event !== "restore_requested" && result.state !== "pending") {
                            throw Error("recovery_stale");
                          }
                          clear();
                          setMessage(t("recovery.sent"));
                        })}
                    >
                      {t("recovery.request")}
                    </Button>
                  )}
                </div>
              )
              : (
                <form
                  className="space-y-3 rounded-xl bg-slate-50 p-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void run(async () => {
                      try {
                        await downloadArchive(school, snapshot, password, () => alive.current);
                        setMessage(t("backup.success"));
                      } finally {
                        clear();
                      }
                    });
                  }}
                >
                  <p>{t("recovery.passhelp")}</p>
                  <label className="block">
                    {t("recovery.pass")}
                    <Input
                      type="password"
                      autoComplete="new-password"
                      disabled={busy}
                      minLength={12}
                      maxLength={1024}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </label>
                  <label className="block">
                    {t("recovery.confirm")}
                    <Input
                      type="password"
                      autoComplete="new-password"
                      disabled={busy}
                      required
                      maxLength={1024}
                      value={confirm}
                      onChange={(e) => setConfirm(e.target.value)}
                    />
                  </label>
                  <Button type="submit" disabled={busy || password.length < 12 || password !== confirm}>
                    {t("recovery.save")}
                  </Button>
                  <Button variant="ghost" type="button" disabled={busy} onClick={clear}>
                    {t("recovery.cancel")}
                  </Button>
                </form>
              ))}
          </div>
        );
      })}
    </section>
  );
}
