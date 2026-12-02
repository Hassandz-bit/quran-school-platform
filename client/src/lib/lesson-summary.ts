import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseClient } from "./supabase";
import { canAccessAttendanceClass, type AttendanceStatus } from "./attendance";
import { canAccessMemorizationClass, getMemorizationRatingLabel, getMemorizationResultLabel, getMemorizationSessionLabel, getSurahByNumber, type MemorizationSessionType, type MemorizationSessionResult } from "./memorization";

export type LessonScope = { schoolId: string; branchId: string; classId: string; date: string };
type Student = { id: string; first_name: string; last_name: string; status: string };
type Attendance = { id: string; student_id: string; status: AttendanceStatus; note: string | null };
export type LessonRecitation = { id: string; student_id: string; session_type: MemorizationSessionType; surah_number: number; ayah_start: number; ayah_end: number; rating: number; recitation_result: MemorizationSessionResult | null; errors_count: number; notes: string | null; focus_words: string | null; next_assignment: string | null };
export type LessonSummaryData = { students: Student[]; attendance: Attendance[]; recitations: LessonRecitation[] };

async function readAll<T>(page: (start: number, end: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>): Promise<T[]> {
  const rows: T[] = [];
  for (let offset = 0; ; offset += 500) {
    const result = await page(offset, offset + 499);
    if (result.error) throw result.error;
    const batch = (result.data ?? []) as T[];
    rows.push(...batch);
    if (batch.length < 500) return rows;
  }
}

// Fresh, read-only queries. Existing permissions and RLS remain authoritative.
export async function fetchLessonSummary(scope: LessonScope, client: SupabaseClient = getSupabaseClient()): Promise<LessonSummaryData> {
  if (!scope.schoolId || !scope.branchId || !scope.classId || !/^\d{4}-\d{2}-\d{2}$/.test(scope.date)) throw new Error("invalid_lesson_scope");
  const { schoolId, branchId, classId, date } = scope;
  const permissions = await Promise.all([
    canAccessAttendanceClass(client, schoolId, branchId, classId, "attendance.view"),
    canAccessAttendanceClass(client, schoolId, branchId, classId, "attendance.manage"),
    canAccessMemorizationClass(client, schoolId, branchId, classId, "memorization.view"),
    canAccessMemorizationClass(client, schoolId, branchId, classId, "memorization.manage"),
  ]);
  if (!(permissions[0] || permissions[1]) || !(permissions[2] || permissions[3])) throw new Error("lesson_summary_permission_required");
  const scoped = (table: string, columns: string) => client.from(table).select(columns)
    .eq("school_id", schoolId).eq("branch_id", branchId).eq("class_id", classId);
  const [students, session, recitations] = await Promise.all([
    readAll<Student>((start, end) => scoped("students", "id, first_name, last_name, status").order("id").range(start, end)),
    scoped("attendance_sessions", "id").eq("session_date", date).maybeSingle(),
    readAll<LessonRecitation>((start, end) => scoped("memorization_records", "id, student_id, session_type, surah_number, ayah_start, ayah_end, rating, recitation_result, errors_count, notes, focus_words, next_assignment")
      .eq("record_date", date).order("id").range(start, end)),
  ]);
  if (session.error) throw session.error;
  const attendance = session.data ? await readAll<Attendance>((start, end) => scoped("attendance_records", "id, student_id, status, note")
    .eq("session_id", session.data!.id).order("id").range(start, end)) : [];
  return { students, attendance, recitations };
}

const attendanceLabels: Record<AttendanceStatus, string> = { present: "حاضر", absent: "غائب", late: "متأخر", excused_absence: "غياب مبرر" };
const clean = (value: string | null | undefined) => (value ?? "").trim();

export function buildLessonSummary(data: LessonSummaryData, heading: { school: string; className: string; date: string }, includeNotes = true): string {
  const ids = new Set(data.students.filter(s => s.status === "active").map(s => s.id));
  for (const row of [...data.attendance, ...data.recitations]) ids.add(row.student_id);
  if (!ids.size) return "";
  const students = new Map(data.students.map(s => [s.id, s]));
  const attendance = new Map(data.attendance.map(row => [row.student_id, row]));
  const recitations = new Map<string, LessonRecitation[]>();
  for (const row of data.recitations) recitations.set(row.student_id, [...(recitations.get(row.student_id) ?? []), row]);
  const count = (status: AttendanceStatus) => data.attendance.filter(row => row.status === status).length;
  const missing = [...ids].filter(id => !attendance.has(id)).length;
  const lines = ["*ملخص الحصة*", clean(heading.school), "الحلقة: " + clean(heading.className), "التاريخ: " + heading.date, "",
    "الحضور: " + count("present") + " | الغياب: " + count("absent") + " | المتأخرون: " + count("late") + " | غياب مبرر: " + count("excused_absence"),
    "حضور غير مسجل: " + missing, ""];
  const ordered = [...ids].sort((a, b) => {
    const x = students.get(a), y = students.get(b);
    return ((x?.last_name ?? "") + (x?.first_name ?? "")).localeCompare((y?.last_name ?? "") + (y?.first_name ?? ""), "ar");
  });
  for (const id of ordered) {
    const student = students.get(id);
    const present = attendance.get(id);
    const records = recitations.get(id) ?? [];
    lines.push("*" + (student ? clean(student.first_name + " " + student.last_name) : "طالب لم يعد ضمن القائمة الحالية") + "*");
    lines.push("الحضور: " + (present ? attendanceLabels[present.status] : "غير مسجل"));
    if (!records.length) lines.push("التسميع والمراجعة: لا يوجد سجل محفوظ لهذا التاريخ.");
    for (const record of records) {
      lines.push(getMemorizationSessionLabel(record.session_type) + ": سورة " + getSurahByNumber(record.surah_number).name + "، الآيات " + record.ayah_start + "–" + record.ayah_end);
      lines.push("النتيجة: " + getMemorizationResultLabel(record.recitation_result) + " | التقييم: " + getMemorizationRatingLabel(record.rating) + " | الأخطاء: " + record.errors_count);
      if (includeNotes && clean(record.notes)) lines.push("ملاحظات: " + clean(record.notes));
      if (includeNotes && clean(record.focus_words)) lines.push("كلمات للتركيز: " + clean(record.focus_words));
      if (includeNotes && clean(record.next_assignment)) lines.push("الواجب القادم: " + clean(record.next_assignment));
    }
    if (includeNotes && clean(present?.note)) lines.push("ملاحظة الحضور: " + clean(present?.note));
    lines.push("");
  }
  lines.push("الملخص مبني على السجلات المحفوظة المتاحة عند إعداده.");
  return lines.join("\n");
}

// Long reports use full-text copy/native sharing, never truncation.
export function lessonWhatsAppUrl(message: string): string | null {
  const url = "https://wa.me/?text=" + encodeURIComponent(message);
  return message.trim() && url.length <= 8000 ? url : null;
}
