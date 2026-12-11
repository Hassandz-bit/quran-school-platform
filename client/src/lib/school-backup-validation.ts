import { getSupabaseClient } from "@/lib/supabase";
import { validateSchoolBackupPackage } from "../../../supabase/functions/validate-school-backup/logic.ts";

const MAX_BACKUP_BYTES = 50 * 1024 * 1024;

export type BackupDryRunResult = {
  valid: boolean;
  errors: string[];
  warnings: string[];
  tableCounts: Record<string, number>;
  totalRecords: number;
  snapshotId: string | null;
  checksumSha256: string | null;
  integrity: "verified" | "unregistered" | "registry_unavailable" | "unchecked";
};

async function sha256Hex(text: string) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(hash))
    .map(byte => byte.toString(16).padStart(2, "0"))
    .join("");
}


export async function dryRunSchoolBackupFile(
  file: File,
  schoolId: string
): Promise<BackupDryRunResult> {
  if (file.size <= 0 || file.size > MAX_BACKUP_BYTES) {
    return {
      valid: false,
      errors: [file.size <= 0 ? "invalid_package" : "backup_too_large"],
      warnings: [],
      tableCounts: {},
      totalRecords: 0,
      snapshotId: null,
      checksumSha256: null,
      integrity: "unchecked",
    };
  }

  const text = await file.text();
  const checksumSha256 = await sha256Hex(text);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return {
      valid: false,
      errors: ["invalid_package"],
      warnings: [],
      tableCounts: {},
      totalRecords: 0,
      snapshotId: null,
      checksumSha256,
      integrity: "unchecked",
    };
  }

  const structural = validateSchoolBackupPackage(parsed, schoolId);
  const errors = [...structural.errors];
  const warnings = [...structural.warnings];
  let integrity: BackupDryRunResult["integrity"] = "unchecked";

  if (structural.snapshotId) {
    const { data, error } = await getSupabaseClient()
      .from("school_backup_snapshots")
      .select("id,status,checksum_sha256")
      .eq("id", structural.snapshotId)
      .eq("school_id", schoolId)
      .maybeSingle();

    if (error) {
      integrity = "registry_unavailable";
      warnings.push("integrity_registry_unavailable");
    } else if (!data) {
      integrity = "unregistered";
      warnings.push("snapshot_not_registered");
    } else if (data.status !== "ready" || !data.checksum_sha256) {
      errors.push("snapshot_not_ready");
    } else if (data.checksum_sha256 !== checksumSha256) {
      errors.push("checksum_mismatch");
    } else {
      integrity = "verified";
    }
  }

  const uniqueErrors = [...new Set(errors)];
  const uniqueWarnings = [...new Set(warnings)];
  const totalRecords = Object.values(structural.tableCounts).reduce(
    (sum, count) => sum + count,
    0
  );

  return {
    valid: uniqueErrors.length === 0,
    errors: uniqueErrors,
    warnings: uniqueWarnings,
    tableCounts: structural.tableCounts,
    totalRecords,
    snapshotId: structural.snapshotId,
    checksumSha256,
    integrity,
  };
}
