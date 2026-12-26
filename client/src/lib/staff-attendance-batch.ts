import type { StaffAttendanceCandidate, StaffAttendanceRecord } from "./staff-attendance";

export type StaffScheduleOption = {
  teacher_id: string | null; payee_kind: string; schedule_label: string;
  weekday: number; start_time: string; end_time: string;
};
export type BatchAttendanceRow = {
  key: string; candidate: StaffAttendanceCandidate;
  unitKind: StaffAttendanceRecord["unitKind"];
  sessionLabel: string; scheduleTime: string; status: StaffAttendanceRecord["status"] | "";
  units: string; note: string; saved: boolean;
};
const identity = (candidate: Pick<StaffAttendanceCandidate, "payeeKind" | "teacherId" | "employeeId">) =>
  `${candidate.payeeKind}:${candidate.teacherId ?? candidate.employeeId}`;

// Never overwrite a previous record from the bulk entry form. The individual correction flow is separate.
export function hasStaffBatchRecord(row: BatchAttendanceRow, records: readonly StaffAttendanceRecord[], date: string) {
  return records.some(record => record.date === date && identity(record) === identity(row.candidate)
    && (row.candidate.payeeKind !== "teacher" || row.unitKind !== "session" || record.unitKind !== "session"
      || (record.sessionLabel ?? "").trim() === row.sessionLabel.trim()));
}

export function buildStaffBatchRows(candidates: readonly StaffAttendanceCandidate[], schedules: readonly StaffScheduleOption[], records: readonly StaffAttendanceRecord[], date: string): BatchAttendanceRow[] {
  const weekday = new Date(`${date}T12:00:00`).getDay();
  return candidates.flatMap(candidate => {
    const payUnit = candidate.payUnit;
    const unitKind = payUnit === "month" || payUnit === "manual" ? (candidate.payeeKind === "teacher" ? "session" : "day") : payUnit;
    const sessions = candidate.payeeKind === "teacher" && unitKind === "session"
      ? [...new Map(schedules.filter(s => s.payee_kind === "teacher" && s.teacher_id === candidate.teacherId && Number(s.weekday) === weekday && s.schedule_label.trim()).map(s => [s.schedule_label.trim(), s])).values()]
      : [];
    return (sessions.length ? sessions : [null]).map(session => {
      const sessionLabel = session?.schedule_label.trim() ?? "";
      const row: BatchAttendanceRow = {
        key: JSON.stringify([identity(candidate), sessionLabel]), candidate, unitKind, sessionLabel,
        scheduleTime: session ? `${session.start_time.slice(0, 5)}–${session.end_time.slice(0, 5)}` : "",
        status: "", units: unitKind === "day" || unitKind === "session" ? "1" : "", note: "", saved: false,
      };
      return { ...row, saved: hasStaffBatchRecord(row, records, date) };
    });
  });
}

// Only these keys are protected by deployed unique indexes. Hour/task and other
// units can legitimately have multiple rows per day, so a retry could duplicate pay.
export function canSaveStaffBatchRow(row: BatchAttendanceRow): boolean {
  return (row.candidate.payeeKind === "employee" && Boolean(row.candidate.employeeId) && row.unitKind === "day")
    || (row.candidate.payeeKind === "teacher" && Boolean(row.candidate.teacherId) && row.unitKind === "session");
}

export function staffBatchUnits(row: BatchAttendanceRow): number | null {
  if (!row.status || row.saved || !canSaveStaffBatchRow(row)) return null;
  if (row.candidate.payeeKind === "teacher" && row.unitKind === "session" && !row.sessionLabel.trim()) return null;
  if (row.sessionLabel.trim().length > 120 || row.note.trim().length > 500) return null;
  if (row.status === "absent" || row.status === "leave") return 0;
  if (!row.units.trim()) return null;
  const value = Number(row.units);
  return Number.isFinite(value) && value >= 0 && value <= 100 && (row.status === "excused" || value > 0) ? value : null;
}
