import { getSupabaseClient } from "./supabase";
import { pack, unpack } from "./recovery-archive";
import type { BackupDryRunResult } from "./school-backup-validation";
import type { Ticket } from "../../../supabase/functions/school-recovery/archive";

export type Plan = {
  missing: number;
  conflicts: number;
  protectedMissing: number;
  additional: number;
  missingFiles: number;
  changedFiles: number;
  files: number;
  eligible: boolean;
  plan: string;
  changes: Record<string, number[]>;
};
export async function recovery<T>(
  school: string | null,
  action: string,
  params: Record<string, unknown> = {},
): Promise<T> {
  const { data, error } = await getSupabaseClient().functions.invoke("school-recovery", {
    body: { ...params, school, action },
  });
  if (error || !data) {
    const response = error?.context;
    const code = response instanceof Response ? (await response.json().catch(() => null))?.error : null;
    throw Error(code ?? "recovery_failed");
  }
  return data as T;
}
export async function downloadArchive(
  school: string,
  snapshot: string,
  password: string,
  stillCurrent: () => boolean,
) {
  const { ticket, urls } = await recovery<{ ticket: Ticket; urls: string[] }>(school, "download", {
    snapshot,
  });
  if (ticket.school !== school || ticket.snapshot !== snapshot) throw Error("recovery_scope");
  const blob = await pack(ticket, password, async (n) => {
    if (!stillCurrent()) throw Error("recovery_scope");
    if (!urls.length) {
      const result = await recovery<{ urls: string[] }>(school, "links", {
        snapshot,
        start: n,
        length: 1,
      });
      urls.push(...result.urls);
    }
    const url = urls.shift();
    if (!url || new URL(url).protocol !== "https:") throw Error("recovery_link");
    const response = await fetch(url, {
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
    });
    if (!response.ok) throw Error("recovery_link");
    return new Uint8Array(await response.arrayBuffer());
  });
  if (!stillCurrent()) return;
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "quranos-" + snapshot + ".qosbackup";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export async function verifyArchive(
  file: File,
  school: string,
  password: string,
): Promise<BackupDryRunResult> {
  const { manifest, hash } = await unpack(file, password, school);
  const { data, error } = await getSupabaseClient().from("school_backup_snapshots").select(
    "checksum_sha256",
  )
    .eq("school_id", school).eq("id", manifest.snapshot).eq("format_version", 2).maybeSingle();
  if (data && data.checksum_sha256 !== hash) throw Error("recovery_checksum");
  const integrity = error ? "registry_unavailable" : data ? "verified" : "unregistered";
  return {
    valid: true,
    integrity,
    errors: [],
    warnings: integrity === "verified" ? [] : [integrity],
    snapshotId: manifest.snapshot,
    checksumSha256: hash,
    tableCounts: manifest.counts,
    totalRecords: Object.entries(manifest.counts).reduce((n, [k, v]) => k === "files" ? n : n + v, 0),
  };
}
