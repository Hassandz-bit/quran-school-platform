type ScopedDraft = { userId: string; schoolId: string };
type AttendanceEntry = ScopedDraft & { syncState: string; operationId: string | null };
type MemorizationEntry = ScopedDraft & { state: string };

export function summarizeLocalSync(
  userId: string, schoolId: string,
  attendance: readonly AttendanceEntry[], memorization: readonly MemorizationEntry[]
) {
  const counts = { attendance: 0, memorization: 0, local: 0, queued: 0, review: 0 };
  if (!userId || !schoolId) return counts;
  const inScope = (row: ScopedDraft) => row.userId === userId && row.schoolId === schoolId;
  for (const row of attendance.filter(inScope)) {
    counts.attendance++;
    if (row.syncState === "conflict" || row.syncState === "failed") counts.review++;
    else if (row.operationId && (row.syncState === "pending" || row.syncState === "syncing")) counts.queued++;
    else counts.local++;
  }
  for (const row of memorization.filter(inScope)) {
    counts.memorization++;
    if (row.state === "conflict" || row.state === "failed") counts.review++;
    else if (row.state === "pending" || row.state === "syncing") counts.queued++;
    else counts.local++;
  }
  return counts;
}
