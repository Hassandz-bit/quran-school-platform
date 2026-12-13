export type AttendanceState = "present" | "late" | "absent" | "excused_absence";
export type DraftRow = { status: AttendanceState | ""; note: string; arrivalTime: string };
type RosterStudent = { id: string; attendance: null | { status: AttendanceState; note: string | null; arrivalTime: string | null; updatedAt: string } };

export function changedSubstituteAttendanceRows(students: RosterStudent[], drafts: Record<string, DraftRow>) {
  return students.flatMap(student => {
    const draft = drafts[student.id];
    if (!draft?.status) return [];
    const prior = student.attendance;
    const arrival = (draft.status === "late" || draft.status === "present") && draft.arrivalTime ? draft.arrivalTime : null;
    const note = draft.note.trim() || null;
    const normalizedTime = (value: string | null) => value?.replace(/^(\d{2}:\d{2}):00(?:\.0+)?$/, "$1") ?? null;
    if (prior && draft.status === prior.status && note === (prior.note?.trim() || null) && normalizedTime(arrival) === normalizedTime(prior.arrivalTime)) return [];
    return [{ student_id: student.id, status: draft.status, arrival_time: arrival, note, expected_updated_at: prior?.updatedAt ?? null }];
  });
}

export function validSubstitutePortion(start: number, end: number, ayahCount: number): boolean {
  return Number.isInteger(start) && Number.isInteger(end) && start >= 1 && end >= start && end <= ayahCount;
}
