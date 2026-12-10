import { getSupabaseClient } from "./supabase.ts";
import { canAccessAttendanceClass, fetchAttendanceRoster } from "./attendance.ts";
import { canAccessMemorizationClass, getMemorizationSessionLabel, getMemorizationRatingLabel, getMemorizationResultLabel, getSurahByNumber, type MemorizationSessionType, type MemorizationSessionResult } from "./memorization.ts";

export function normalizeWhatsAppPhone(raw: string): string | null {
  const clean = raw.trim().replace(/[٠-٩]/g,ch=>String(ch.charCodeAt(0)-0x660)).replace(/[۰-۹]/g,ch=>String(ch.charCodeAt(0)-0x6f0)).replace(/[\s().-]/g, "");
  const digits = clean.startsWith("+") ? clean.slice(1) : clean.startsWith("00") ? clean.slice(2) : /^0[567]\d{8}$/.test(clean) ? "213" + clean.slice(1) : clean;
  return /^[1-9]\d{7,14}$/.test(digits) ? digits : null;
}
export function whatsappDraftUrl(message: string, phone?: string): string {
  const normalized = phone === undefined ? "" : normalizeWhatsAppPhone(phone);
  if (normalized === null) throw new Error("invalid_whatsapp_phone");
  return "https://wa.me/" + normalized + "?text=" + encodeURIComponent(message);
}

type Scope = { schoolId: string; branchId: string; classId: string; date: string };
type QuranRow = { id: string; student_id: string; session_type: MemorizationSessionType; surah_number: number; ayah_start: number; ayah_end: number; rating: number; recitation_result: MemorizationSessionResult | null; next_assignment: string | null; notes: string | null };
type StudentContact = { id: string; guardian_name: string; guardian_phone: string };
const statusLabels = { present: "حاضر", absent: "غائب", late: "متأخر", excused_absence: "غياب مبرر" } as const;
export type SessionReport = { id: string; name: string; guardian: string; phone: string | null; attendance: string; quran: string[]; notes: string[] };
export async function loadWhatsAppSessionReports(scope: Scope) {
  const client = getSupabaseClient();
  if (!await canAccessAttendanceClass(client, scope.schoolId, scope.branchId, scope.classId, "attendance.manage")) throw new Error("access_denied");
  const [roster, quranView, quranManage] = await Promise.all([
    fetchAttendanceRoster(scope.schoolId, scope.branchId, scope.classId, scope.date, client),
    canAccessMemorizationClass(client, scope.schoolId, scope.branchId, scope.classId, "memorization.view"),
    canAccessMemorizationClass(client, scope.schoolId, scope.branchId, scope.classId, "memorization.manage"),
  ]);
  const quranAllowed = quranView || quranManage;
  const contacts: StudentContact[] = [];
  const records: QuranRow[] = [];
  // Keep all requests scoped to the selected school, branch, class and authorized active roster.
  for (let i = 0; i < roster.rows.length; i += 100) {
    const ids = roster.rows.slice(i, i + 100).map(row => row.id);
    const result = await client.from("students").select("id,guardian_name,guardian_phone").eq("school_id", scope.schoolId).eq("branch_id", scope.branchId).eq("class_id", scope.classId).eq("status","active").in("id", ids);
    if (result.error) throw result.error;
    contacts.push(...(result.data ?? []) as StudentContact[]);
    if (quranAllowed) {
      for (let offset = 0; ; offset += 200) {
        const result = await client.from("memorization_records").select("id,student_id,session_type,surah_number,ayah_start,ayah_end,rating,recitation_result,next_assignment,notes").eq("school_id",scope.schoolId).eq("branch_id",scope.branchId).eq("class_id",scope.classId).eq("record_date",scope.date).in("student_id",ids).order("id").range(offset,offset+199);
        if (result.error) throw result.error;
        const page = (result.data ?? []) as QuranRow[];
        records.push(...page);
        if (page.length < 200) break;
      }
    }
  }
  const reports: SessionReport[] = roster.rows.map(row => {
    const contact = contacts.find(item => item.id === row.id);
    const own = records.filter(item => item.student_id === row.id);
    return {
      id: row.id, name: row.fullName, guardian: contact?.guardian_name ?? "", phone: normalizeWhatsAppPhone(contact?.guardian_phone ?? ""),
      attendance: row.recordId && row.status ? statusLabels[row.status] : "غير مسجل",
      quran: own.map(item => [getMemorizationSessionLabel(item.session_type), "سورة " + getSurahByNumber(item.surah_number).name + " (" + item.ayah_start + "–" + item.ayah_end + ")", getMemorizationRatingLabel(item.rating), getMemorizationResultLabel(item.recitation_result), item.next_assignment?.trim() ? "الواجب القادم: " + item.next_assignment.trim() : ""].filter(Boolean).join(" · ")),
      notes: [...(row.recordId && row.note.trim() ? [row.note.trim()] : []), ...own.flatMap(item => item.notes?.trim() ? [item.notes.trim()] : [])],
    };
  });
  return { reports, quranAllowed };
}
export function individualSessionMessage(school: string, date: string, report: SessionReport, quranAllowed: boolean, includeNotes = false) {
  return ["السلام عليكم ورحمة الله وبركاته", "📘 " + school, "📅 محصلة الحصة: " + date, "الطالب: " + report.name, "الحضور: " + report.attendance, ...(quranAllowed ? ["الحفظ والمراجعة:", ...(report.quran.length ? report.quran.map(line => "• " + line) : ["لا توجد سجلات لهذا اليوم."])] : ["الحفظ والمراجعة: غير متاح ضمن الصلاحيات الحالية."]), ...(includeNotes && report.notes.length ? ["الملاحظات:", ...report.notes.map(line => "• " + line)] : []), "بارك الله في جهودكم ومتابعتكم."].join("\n");
}
export function classSessionMessage(school: string, className: string, date: string, reports: SessionReport[]) {
  return ["السلام عليكم ورحمة الله وبركاته", "📘 " + school, "الحلقة: " + className, "📅 " + date, "ملخص الحضور:", ...["حاضر","غائب","متأخر","غياب مبرر","غير مسجل"].map(status => status + ": " + reports.filter(row => row.attendance === status).length), "نرجو من الأولياء متابعة أبنائهم والاستعداد للحصة القادمة."].join("\n");
}
