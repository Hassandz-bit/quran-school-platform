/** Keep explicit server denials distinct from temporary connectivity failures. */
export function academicSyncErrorText(error: unknown): string {
  if (typeof error === "object" && error !== null) {
    const item = error as { code?: unknown; message?: unknown };
    return [item.code, item.message].filter(value => typeof value === "string").join(" ").toLowerCase();
  }
  return String(error ?? "").toLowerCase();
}

export function isAcademicSyncConflict(error: unknown): boolean {
  return /(?:^|\s)(?:42501|pgrst301|23505|40p01)(?:\s|$)|row-level security|permission denied|attendance_(?:record_conflict|roster_changed|permission_required|operation_id_reused)|academic_substitution_required|substitution_(?:required|session_ended|confirmed_absence_required)|memorization_teacher_(?:identity_mismatch|update_forbidden)/.test(academicSyncErrorText(error));
}

export function isAcademicSyncNetworkFailure(error: unknown, online: boolean): boolean {
  if (isAcademicSyncConflict(error)) return false;
  return !online || /failed to fetch|networkerror|fetch failed|load failed|network request failed|timeout|connection reset|\b50[234]\b/.test(academicSyncErrorText(error));
}
