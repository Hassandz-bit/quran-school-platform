import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseClient } from "./supabase";

export type SubstitutionAction = "attendance" | "memorization";
export type SubstitutionScope = {
  schoolId: string;
  branchId: string;
  classId: string;
  sessionDate: string;
};
export type IssueSubstitutionInput = SubstitutionScope & {
  absenceRecordId: string;
  substituteProfileId: string;
  allowAttendance: boolean;
  allowMemorization: boolean;
  reason: string;
};

function scopeArgs(scope: SubstitutionScope) {
  return {
    target_school_id: scope.schoolId,
    target_branch_id: scope.branchId,
    target_class_id: scope.classId,
    target_session_date: scope.sessionDate,
  };
}

// This module remains unused by production pages until the server migration
// and mutation guards have passed integration tests. UI probes are not authorization.
export async function issueAcademicSubstitution(
  input: IssueSubstitutionInput,
  client: SupabaseClient = getSupabaseClient()
): Promise<string> {
  const reason = input.reason.trim();
  if (!reason || reason.length > 500 || (!input.allowAttendance && !input.allowMemorization)) {
    throw new Error("SUBSTITUTION_INVALID_INPUT");
  }
  const { data, error } = await client.rpc("issue_academic_substitution", {
    ...scopeArgs(input),
    target_absence_record_id: input.absenceRecordId,
    target_substitute_profile_id: input.substituteProfileId,
    target_allow_attendance: input.allowAttendance,
    target_allow_memorization: input.allowMemorization,
    target_reason: reason,
  });
  if (error) throw error;
  if (typeof data !== "string" || !data) throw new Error("SUBSTITUTION_INVALID_RESPONSE");
  return data;
}

export async function revokeAcademicSubstitution(
  id: string,
  reason: string,
  client: SupabaseClient = getSupabaseClient()
): Promise<boolean> {
  if (!reason.trim() || reason.trim().length > 500) throw new Error("SUBSTITUTION_REASON_REQUIRED");
  const { data, error } = await client.rpc("revoke_academic_substitution", {
    target_id: id,
    target_reason: reason.trim(),
  });
  if (error) throw error;
  return data === true;
}

export async function hasActiveAcademicSubstitution(
  scope: SubstitutionScope,
  action: SubstitutionAction,
  client: SupabaseClient = getSupabaseClient()
): Promise<boolean> {
  const { data, error } = await client.rpc("has_active_academic_substitution", {
    ...scopeArgs(scope),
    target_action: action,
  });
  if (error) throw error;
  return data === true;
}

const messages: Record<string, readonly [string, string]> = {
  SUBSTITUTION_MANAGER_REQUIRED: ["لا تملك صلاحية اعتماد هذا التكليف أو إلغائه.", "You are not authorized to issue or revoke this assignment."],
  SUBSTITUTION_INVALID_INPUT: ["أكمل البيانات وحدد صلاحية واحدة على الأقل وسبب التكليف.", "Complete the details and select at least one permission and a reason."],
  SUBSTITUTION_CONFIRMED_ABSENCE_REQUIRED: ["يلزم إثبات غياب المعلم في التاريخ المحدد.", "A confirmed teacher absence is required for this date."],
  SUBSTITUTION_SCHEDULE_REQUIRED: ["يجب ضبط توقيت بداية الحصة ونهايتها.", "The class must have valid start and end times."],
  SUBSTITUTION_SESSION_ENDED: ["انتهى توقيت الحصة المحددة.", "The selected session has ended."],
  SUBSTITUTION_TEACHER_INVALID: ["المعلم الغائب غير مسند إلى الحلقة أو تم اختياره مستخلفًا لنفسه.", "The absent teacher is not assigned to the class or was selected as their own substitute."],
  SUBSTITUTION_COTEACHER_REVIEW_REQUIRED: ["توجد للحلقة تعيينات تعليمية أخرى تحتاج إلى مراجعة.", "Other teaching assignments for this class require review."],
  SUBSTITUTION_RECIPIENT_INELIGIBLE: ["الشخص المختار غير مؤهل للاستخلاف في هذا الفرع.", "The selected person is not eligible to substitute in this branch."],
  SUBSTITUTION_OVERLAP: ["للمستخلف تكليف متداخل مع توقيت هذه الحصة.", "The substitute has an overlapping assignment."],
  SUBSTITUTION_REASON_REQUIRED: ["أدخل سبب الإلغاء.", "Enter a cancellation reason."],
};
export function getSubstitutionErrorMessage(error: unknown, locale: "ar" | "en" = "ar"): string {
  const message = typeof error === "object" && error !== null && "message" in error
    ? String(error.message) : String(error);
  const pair = messages[message];
  return pair?.[locale === "ar" ? 0 : 1] ??
    (locale === "ar" ? "تعذر تنفيذ عملية الاستخلاف. تحقق من الصلاحيات والاتصال." : "The substitution operation could not be completed. Check permissions and connectivity.");
}
