import { RecoveryPanel } from "@/components/RecoveryPanel";
import { isV2 } from "@/lib/recovery-archive";
import { verifyArchive } from "@/lib/recovery-cloud";
import { decryptBackupBytes, isEncryptedBackup, MAX_ENCRYPTED_BACKUP_BYTES } from "@/lib/backup-encryption";
import { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Download,
  FileSearch,
  RefreshCw,
  ShieldAlert,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { useLocale } from "@/contexts/LocaleContext";
import {
  dryRunSchoolBackupFile,
  type BackupDryRunResult,
} from "@/lib/school-backup-validation";
import {
  createAndDownloadSchoolBackup,
  listSchoolBackups,
  type SchoolBackupSnapshot,
} from "@/lib/school-backups";

function integrityLabel(
  integrity: BackupDryRunResult["integrity"],
  t: ReturnType<typeof useLocale>["t"]
) {
  if (integrity === "verified") return t("backup.integrityVerified");
  if (integrity === "unregistered") return t("backup.integrityUnregistered");
  if (integrity === "registry_unavailable") return t("backup.integrityUnavailable");
  return null;
}

export default function SchoolBackups() {
  const { school, user } = useAuth();
  return <SchoolBackupsContent key={JSON.stringify([user?.id, school?.id])}/>;
}

function SchoolBackupsContent() {
  const { school } = useAuth();
  const { direction, t } = useLocale();
  const [items, setItems] = useState<SchoolBackupSnapshot[]>([]);
  const [busy, setBusy] = useState(false);
  const [encrypt, setEncrypt] = useState(true);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [checkPassword, setCheckPassword] = useState("");
  const [fileError, setFileError] = useState(false);
  const [historyError, setHistoryError] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checkedFileName, setCheckedFileName] = useState("");
  const [dryRun, setDryRun] = useState<BackupDryRunResult | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const refresh = async () => {
    if (!school?.id) return;
    setHistoryError(false);
    try {
      setItems(await listSchoolBackups(school.id));
    } catch {
      setItems([]);
      setHistoryError(true);
    }
  };

  useEffect(() => {
    void refresh();
  }, [school?.id]);

  const createBackup = async () => {
    if (!school?.id || busy || (encrypt && (password.length < 12 || password !== confirmPassword))) return;
    setBusy(true);
    try {
      await createAndDownloadSchoolBackup({
        schoolId: school.id,
        schoolSlug: school.slug ?? "school",
        password: encrypt ? password : undefined,
      });
      toast.success(t("backup.success"));
      await refresh();
    } catch {
      toast.error(t("backup.error"));
    } finally {
      setBusy(false);
      setPassword(""); setConfirmPassword("");
    }
  };

  const checkBackupFile = async (file: File | null) => {
    if (!file || !school?.id || checking) return;
    setChecking(true);
    setCheckedFileName(file.name);
    setDryRun(null);
    setFileError(false);
    try {
      const prefix = new Uint8Array(await file.slice(0,8).arrayBuffer());
      if (isV2(prefix)) {
        setDryRun(await verifyArchive(file, school.id, checkPassword));
        return;
      }
      if (file.size > MAX_ENCRYPTED_BACKUP_BYTES) throw new Error("backup_size_limit");
      const encryptedFile = isEncryptedBackup(prefix);
      const plain = encryptedFile ? new File([await decryptBackupBytes(new Uint8Array(await file.arrayBuffer()), checkPassword)], file.name, {type:"application/json"}) : file;
      const result = await dryRunSchoolBackupFile(plain, school.id);
      setDryRun(result);
    } catch {
      setFileError(true);
      setDryRun({
        valid: false,
        errors: ["dry_run_failed"],
        warnings: [],
        tableCounts: {},
        totalRecords: 0,
        snapshotId: null,
        checksumSha256: null,
        integrity: "unchecked",
      });
    } finally {
      setChecking(false);
      setCheckPassword("");
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const integrityText = dryRun ? integrityLabel(dryRun.integrity, t) : null;

  return (
    <main className="min-h-full bg-[#F7F8F3] p-4 sm:p-6" dir={direction}>
      <div className="mx-auto max-w-4xl space-y-5">
        <section className="rounded-3xl border bg-white p-6 shadow-sm">
          <h1 className="text-2xl font-extrabold text-[#173B2D]">
            {t("backup.title")}
          </h1>
          <p className="mt-2 text-sm leading-7 text-[#5B6D64]">
            {t("backup.subtitle")}
          </p>
        </section>
        {school?.id && <RecoveryPanel school={school.id} items={items} refresh={refresh} historyError={historyError}/>}
        <details className="rounded-3xl border bg-white p-5">
          <summary className="cursor-pointer font-semibold">{t("recovery.legacy")}</summary>
          <aside className="mt-4 flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm leading-6 text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
            <ShieldAlert size={20} className="mt-1 shrink-0" aria-hidden="true" />
            <div className="min-w-0 space-y-2">
              <h2 className="font-bold">{t("backup.partialTitle")}</h2>
              <p>{t("backup.partialScope")}</p>
              <p>{t("backup.sensitiveFile")}</p>
              <p className="font-semibold">{t("backup.checkNotRestore")}</p>
            </div>
          </aside>
          <div className="mt-4 space-y-3 rounded-xl border p-4">
            <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={encrypt} disabled={busy} onChange={e=>{setEncrypt(e.target.checked);setPassword("");setConfirmPassword("");}}/>تشفير النسخة قبل تنزيلها</label>
            {encrypt ? <>
              <p className="text-xs leading-6 text-gray-600">كلمة المرور لا تُرسل إلى الخادم. احتفظ بها في مكان آمن؛ لا يمكن استرجاع النسخة المشفرة دونها.</p>
              <label className="block text-sm"><span>كلمة مرور النسخة (12 حرفًا على الأقل)</span><input type="password" autoComplete="new-password" maxLength={1024} disabled={busy} value={password} onChange={e=>setPassword(e.target.value)} className="mt-1 h-11 w-full rounded-lg border px-3"/></label>
              <label className="block text-sm"><span>تأكيد كلمة مرور النسخة</span><input type="password" autoComplete="new-password" maxLength={1024} disabled={busy} value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)} className="mt-1 h-11 w-full rounded-lg border px-3"/></label>
            </> : <p role="status" className="text-sm text-amber-800">سيُنزّل الملف دون تشفير. لا تشاركه مع غير المخولين.</p>}
          </div>
          <Button
            className="mt-5 gap-2 bg-[#0B4738] text-white"
            onClick={createBackup}
            disabled={busy || (encrypt && (password.length < 12 || password !== confirmPassword))}
          >
            {busy ? (
              <RefreshCw size={18} className="animate-spin" />
            ) : (
              <Download size={18} />
            )}
            {busy ? t("backup.creating") : t("backup.create")}
          </Button>
          <p className="mt-3 text-xs text-[#697971]">
            {t("backup.manualHelp")}
          </p>
        </details>

        <section className="rounded-3xl border bg-white p-6 shadow-sm">
          <div className="flex items-start gap-3">
            <div className="mt-1 grid size-10 shrink-0 place-items-center rounded-xl bg-[#EAF3EC] text-[#0B4738]">
              <FileSearch size={20} aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="font-bold text-[#173B2D]">
                {t("backup.dryRunTitle")}
              </h2>
              <p className="mt-1 text-sm leading-7 text-[#5B6D64]">
                {t("backup.dryRunDescription")}
              </p>
            </div>
          </div>

          <label className="mt-4 block text-sm"><span>كلمة مرور الملف المشفر (إن وجدت)</span><input type="password" autoComplete="off" maxLength={1024} disabled={checking} value={checkPassword} onChange={e=>setCheckPassword(e.target.value)} className="mt-1 h-11 w-full rounded-lg border px-3"/></label>
          {fileError && <p role="alert" className="mt-2 text-sm text-red-700">تعذر فتح الملف أو فك تشفيره. تحقق من كلمة المرور وسلامة الملف.</p>}
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json,.qosbackup"
            className="sr-only"
            onChange={event => void checkBackupFile(event.target.files?.[0] ?? null)}
          />
          <Button
            type="button"
            variant="outline"
            className="mt-5 gap-2 border-[#0B4738] text-[#0B4738]"
            disabled={checking}
            onClick={() => fileInputRef.current?.click()}
          >
            {checking ? (
              <RefreshCw size={18} className="animate-spin" />
            ) : (
              <Upload size={18} />
            )}
            {checking ? t("backup.validating") : t("backup.selectFile")}
          </Button>

          <p className="mt-3 text-xs font-medium text-[#697971]">
            {t("backup.noWrite")}
          </p>

          {dryRun && (
            <div
              role="status"
              className={`mt-5 rounded-2xl border p-4 ${
                dryRun.valid
                  ? "border-emerald-200 bg-emerald-50/70"
                  : "border-red-200 bg-red-50/70"
              }`}
            >
              <div className="flex items-start gap-3">
                {dryRun.valid ? (
                  <CheckCircle2
                    className="mt-0.5 shrink-0 text-emerald-700"
                    size={22}
                    aria-hidden="true"
                  />
                ) : (
                  <ShieldAlert
                    className="mt-0.5 shrink-0 text-red-700"
                    size={22}
                    aria-hidden="true"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-[#173B2D]">
                    {dryRun.valid
                      ? t("backup.dryRunValid")
                      : t("backup.dryRunInvalid")}
                  </p>
                  {checkedFileName && (
                    <p className="mt-1 truncate text-xs text-[#5B6D64]" dir="auto">
                      {checkedFileName}
                    </p>
                  )}
                  {integrityText && (
                    <p className="mt-2 text-sm text-[#3F5E4E]">{integrityText}</p>
                  )}
                  <div className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
                    <p>
                      <span className="font-semibold">{t("backup.totalRecords")}:</span>{" "}
                      <span dir="ltr">{dryRun.totalRecords}</span>
                    </p>
                    <p>
                      <span className="font-semibold">{t("backup.warningCount")}:</span>{" "}
                      <span dir="ltr">{dryRun.warnings.length}</span>
                    </p>
                    <p>
                      <span className="font-semibold">{t("backup.errorCount")}:</span>{" "}
                      <span dir="ltr">{dryRun.errors.length}</span>
                    </p>
                  </div>
                  {(dryRun.errors.length > 0 || dryRun.warnings.length > 0) && (
                    <ul className="mt-3 max-h-48 overflow-auto break-all rounded-lg border p-3 text-xs space-y-1" dir="ltr">
                      {[...dryRun.errors, ...dryRun.warnings].map(code => <li key={code}>{code}</li>)}
                    </ul>
                  )}
                  {typeof dryRun.tableCounts.files === "number" && <p>{t("recovery.files")} {dryRun.tableCounts.files}</p>}
                  {dryRun.checksumSha256 && (
                    <div className="mt-3">
                      <p className="text-xs font-semibold text-[#5B6D64]">
                        {t("backup.checksum")}
                      </p>
                      <p
                        className="mt-1 break-all font-mono text-[11px] text-[#40554A]"
                        dir="ltr"
                      >
                        {dryRun.checksumSha256}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </section>

        <section className="rounded-3xl border bg-white p-6 shadow-sm">
          <h2 className="font-bold text-[#173B2D]">{t("backup.history")} · V1</h2>
          {historyError ? <p role="alert" className="mt-4 text-sm text-red-700">تعذر تحميل سجل النسخ الاحتياطية.</p> : !items.some(item=>item.format_version===1) ? (
            <p className="mt-4 text-sm text-[#697971]">{t("backup.empty")}</p>
          ) : (
            <div className="mt-4 space-y-2">
              {items.filter(item=>item.format_version===1).map(item => (
                <div key={item.id} className="rounded-xl border p-3 text-sm">
                  <strong>
                    {item.status === "ready"
                      ? t("backup.ready")
                      : item.status === "failed"
                        ? t("backup.failed")
                        : t("backup.generating")}
                  </strong>
                  {item.checksum_sha256 && (
                    <p className="mt-1 truncate font-mono text-xs" dir="ltr">
                      {item.checksum_sha256}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        <p className="text-sm text-[#697971]">{t("recovery.review")}</p>
      </div>
    </main>
  );
}
