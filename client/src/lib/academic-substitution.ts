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

// Server mutation guards authorize every call; UI probes are not authorization.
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
  SUBSTITUTION_REQUIRED: ["انتهت صلاحية الاستخلاف أو تغيرت. احتفظ بالمدخلات للمراجعة.", "Substitution access ended or changed. Keep your entries for review."],
  ACADEMIC_SUBSTITUTION_REQUIRED: ["لا تسمح الصلاحيات الحالية بحفظ هذه الحصة. احتفظ بالمدخلات للمراجعة.", "Current permissions do not allow saving this session. Keep your entries for review."],
  ATTENDANCE_PERMISSION_REQUIRED: ["تغيرت صلاحية الحضور لهذه الحصة. احتفظ بالمدخلات للمراجعة.", "Attendance permission for this session changed. Keep your entries for review."],
  SUBSTITUTION_EXISTING_RECORD: ["يوجد سجل لهذا المقطع؛ راجعه قبل إعادة الإرسال.", "A record already exists for this passage. Review it before retrying."],
  SUBSTITUTION_MANAGER_REQUIRED: ["لا تملك صلاحية اعتماد هذا التكليف أو إلغائه.", "You are not authorized to issue or revoke this assignment."],
  SUBSTITUTION_INVALID_INPUT: ["أكمل البيانات وحدد صلاحية واحدة على الأقل وسبب التكليف.", "Complete the details and select at least one permission and a reason."],
  SUBSTITUTION_CONFIRMED_ABSENCE_REQUIRED: ["يلزم إثبات غياب المعلم في التاريخ المحدد.", "A confirmed teacher absence is required for this date."],
  SUBSTITUTION_SCHEDULE_REQUIRED: ["يجب ضبط توقيت بداية الحصة ونهايتها.", "The class must have valid start and end times."],
  SUBSTITUTION_SESSION_ENDED: ["انتهى توقيت الحصة المحددة.", "The selected session has ended."],
  SUBSTITUTION_TEACHER_INVALID: ["المعلم الغائب غير مسند إلى الحلقة أو تم اختياره مستخلفًا لنفسه.", "The absent teacher is not assigned to the class or was selected as their own substitute."],
  SUBSTITUTION_COTEACHER_REVIEW_REQUIRED: ["توجد للحلقة تعيينات تعليمية أخرى تحتاج إلى مراجعة.", "Other teaching assignments for this class require review."],
  SUBSTITUTION_RECIPIENT_INELIGIBLE: ["الشخص المختار غير مؤهل للاستخلاف في هذا الفرع.", "The selected person is not eligible to substitute in this branch."],
  SUBSTITUTION_REGULAR_TIMETABLE_CONFLICT: ["للمستخلف حصة أصلية متداخلة أو جدول غير مكتمل.", "The substitute has a conflicting regular class or incomplete timetable."],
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

export type SubstitutionAbsence={id:string;teacherId:string;teacherName:string;classId:string;className:string;absenceKind:"day"|"session";startsAt:string|null;endsAt:string|null};
export type SubstitutionCandidate={profileId:string;name:string;role:string};
export type SubstitutionAssignment={id:string;className:string;teacherName:string;substituteName:string;startsAt:string;endsAt:string;allowAttendance:boolean;allowMemorization:boolean;status:string;reason:string};
export type SubstitutionWorkspace={absences:SubstitutionAbsence[];candidates:SubstitutionCandidate[];assignments:SubstitutionAssignment[]};
export type MySubstitution={id:string;classId:string;className:string;branchId:string;sessionDate:string;startsAt:string;endsAt:string;allowAttendance:boolean;allowMemorization:boolean;active:boolean};
export type SubstituteAttendanceStatus="present"|"late"|"absent"|"excused_absence";
export type SubstituteRoster={studyModes?:import("./class-study-modes").StudyModes|null;grantId:string;schoolId:string;branchId:string;classId:string;date:string;teacherId:string;allowAttendance:boolean;allowMemorization:boolean;students:{id:string;name:string;attendance:null|{status:SubstituteAttendanceStatus;arrivalTime:string|null;note:string|null;updatedAt:string}}[]};
export type SubstituteQuranRecord={studentId:string;kind:"new_hifz"|"new_memorization"|"near_revision"|"distant_revision"|"assessment";surah:number;start:number;end:number;rating:number;errors:number;result:"memorized"|"not_memorized"|"revised"|"not_revised";notes:string;next:string};
export async function getSubstitutionWorkspace(schoolId:string,branchId:string,date:string):Promise<SubstitutionWorkspace>{
 const {data,error}=await getSupabaseClient().rpc("get_academic_substitution_workspace",{target_school_id:schoolId,target_branch_id:branchId,target_session_date:date});
 if(error)throw error;
 if(!data||!Array.isArray(data.absences)||!Array.isArray(data.candidates)||!Array.isArray(data.assignments))throw Error("SUBSTITUTION_INVALID_RESPONSE");
 return data as SubstitutionWorkspace;
}
export async function listMySubstitutions(schoolId:string):Promise<MySubstitution[]>{
 const {data,error}=await getSupabaseClient().rpc("list_my_academic_substitutions",{target_school_id:schoolId});
 if(error)throw error;
 if(!Array.isArray(data))throw Error("SUBSTITUTION_INVALID_RESPONSE");
 return data as MySubstitution[];
}
export async function getMySubstitutionRoster(grantId:string):Promise<SubstituteRoster>{
 const {data,error}=await getSupabaseClient().rpc("get_my_substitution_roster",{target_id:grantId});
 if(error)throw error;
 if(!data||data.grantId!==grantId||!Array.isArray(data.students))throw Error("SUBSTITUTION_INVALID_RESPONSE");
 return data as SubstituteRoster;
}
export async function saveSubstituteAttendance(roster:SubstituteRoster,operationId:string,rows:{student_id:string;status:SubstituteAttendanceStatus;arrival_time:string|null;note:string|null;expected_updated_at:string|null}[]){
 if(!roster.allowAttendance||!rows.length||!operationId)throw Error("SUBSTITUTION_INVALID_INPUT");
 const {data,error}=await getSupabaseClient().rpc("save_attendance_batch",{target_operation_id:operationId,target_school_id:roster.schoolId,target_branch_id:roster.branchId,target_class_id:roster.classId,target_session_date:roster.date,target_rows:rows});
 if(error)throw error;
 const result=Array.isArray(data)?data[0]:data;
 if(!result||result.saved_count!==rows.length||typeof result.session_id!=="string")throw Error("SUBSTITUTION_INVALID_RESPONSE");
}
export async function saveSubstituteQuran(grantId:string,operationId:string,record:SubstituteQuranRecord):Promise<string>{
 const {data,error}=await getSupabaseClient().rpc("save_substitute_memorization",{target_id:grantId,target_operation_id:operationId,target_record:record});
 if(error)throw error;
 if(typeof data!=="string"||!data)throw Error("SUBSTITUTION_INVALID_RESPONSE");
 return data;
}
export function operationForPayload(previous:{payload:string;id:string}|null,payload:unknown,createId:()=>string=()=>crypto.randomUUID()){
 const encoded=JSON.stringify(payload);
 return previous?.payload===encoded?previous:{payload:encoded,id:createId()};
}
