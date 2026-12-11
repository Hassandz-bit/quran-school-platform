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

type DraftLocation = ScopedDraft & { classId: string; branchId: string };
type ReviewRow = { module: "attendance" | "memorization"; branchId: string; classId: string; date: string; state: "failed" | "conflict"; count: number };

export function groupLocalSyncReview(
  userId: string, schoolId: string,
  attendance: readonly (AttendanceEntry & DraftLocation & { sessionDate: string })[],
  memorization: readonly (MemorizationEntry & DraftLocation & { recordDate: string })[]
): ReviewRow[] {
  if (!userId || !schoolId) return [];
  const groups = new Map<string, ReviewRow>();
  function add(row: DraftLocation, module: ReviewRow["module"], date: string, state: string) {
    if (row.userId !== userId || row.schoolId !== schoolId || (state !== "failed" && state !== "conflict")) return;
    const key = JSON.stringify([module, row.branchId, row.classId, date, state]);
    const current = groups.get(key);
    if (current) current.count++;
    else groups.set(key, { module, branchId: row.branchId, classId: row.classId, date, state, count: 1 });
  }
  for (const row of attendance) add(row, "attendance", row.sessionDate, row.syncState);
  for (const row of memorization) add(row, "memorization", row.recordDate, row.state);
  return [...groups.values()].sort((a,b) => b.date.localeCompare(a.date) || a.module.localeCompare(b.module));
}

/** Resume only submitted operations, scoped to the current account and school.
 * Opening the relevant module lets the existing server authorization and replay checks run.
 */
export function nextQueuedSession(
  userId: string, schoolId: string,
  attendance: readonly (AttendanceEntry & DraftLocation & { sessionDate: string; savedAt: string })[],
  memorization: readonly (MemorizationEntry & DraftLocation & { recordDate: string; savedAt: string })[]
) {
  if (!userId || !schoolId) return null;
  const scoped = (r: DraftLocation) => r.userId === userId && r.schoolId === schoolId && Boolean(r.branchId && r.classId);
  const queued = (s: string) => s === "pending" || s === "syncing";
  const validDate = (s: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const d = new Date(s + "T00:00:00Z");
    return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10) === s;
  };
  const candidates = [
    ...attendance.filter(r => scoped(r) && r.operationId && queued(r.syncState) && validDate(r.sessionDate)).map(r => ({
      path: "/attendance" as const, branchId: r.branchId, classId: r.classId, date: r.sessionDate, savedAt: r.savedAt
    })),
    ...memorization.filter(r => scoped(r) && queued(r.state) && validDate(r.recordDate)).map(r => ({
      path: "/memorization" as const, branchId: r.branchId, classId: r.classId, date: r.recordDate, savedAt: r.savedAt
    })),
  ];
  return candidates.sort((a,b) => a.savedAt.localeCompare(b.savedAt) || a.path.localeCompare(b.path))[0] ?? null;
}
