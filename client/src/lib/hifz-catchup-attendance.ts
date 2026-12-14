import { canAccessAttendanceClass } from "./attendance";
import { getSupabaseClient } from "./supabase";
import type { HifzAssignedTarget } from "./hifz-catchup";

export type CatchupAbsence = { sessionId: string; studentId: string; date: string; status: "absent" | "excused_absence" };
/** Absences are candidates for review, NOT evidence that a hifz passage was assigned. */
export async function fetchCatchupAbsences(schoolId: string, branchId: string, classId: string, through: string): Promise<CatchupAbsence[] | null> {
  const client = getSupabaseClient();
  const allowed = await Promise.all([
    canAccessAttendanceClass(client,schoolId,branchId,classId,"attendance.view"),
    canAccessAttendanceClass(client,schoolId,branchId,classId,"attendance.manage")
  ]);
  if (!allowed.some(Boolean)) return null;
  const rows: CatchupAbsence[] = [];
  const pageSize=200;
  for (let offset=0;;offset+=pageSize) {
    const { data: sessions,error }=await client.from("attendance_sessions").select("id,session_date")
      .eq("school_id",schoolId).eq("branch_id",branchId).eq("class_id",classId)
      .lte("session_date",through).order("session_date",{ascending:false}).order("id").range(offset,offset+pageSize-1);
    if(error) throw error;
    const page=(sessions??[]) as {id:string;session_date:string}[];
    if(!page.length) break;
    const dates=new Map(page.map(s=>[s.id,s.session_date]));
    for(let recordOffset=0;;recordOffset+=500) {
      const {data: records,error: recordError}=await client.from("attendance_records").select("id,session_id,student_id,status")
        .eq("school_id",schoolId).eq("branch_id",branchId).eq("class_id",classId)
        .in("session_id",page.map(s=>s.id)).in("status",["absent","excused_absence"]).order("id").range(recordOffset,recordOffset+499);
      if(recordError) throw recordError;
      const batch=(records??[]) as {id:string;session_id:string;student_id:string;status:CatchupAbsence["status"]}[];
      for(const r of batch) {
        const date=dates.get(r.session_id);
        if(date) rows.push({sessionId:r.session_id,studentId:r.student_id,date,status:r.status});
      }
      if(batch.length<500) break;
    }
    if(page.length<pageSize) break;
  }
  return rows;
}

export async function fetchCatchupTargets(schoolId: string,branchId: string,classId: string,through: string): Promise<HifzAssignedTarget[]> {
  const client=getSupabaseClient();
  const rows:HifzAssignedTarget[]=[];
  for(let offset=0;;offset+=500) {
    const {data,error}=await client.from("learning_follow_up_targets")
      .select("id,student_id,assigned_on,due_on,status,target_kind,surah_number,ayah_start,ayah_end,notes")
      .eq("school_id",schoolId).eq("branch_id",branchId).eq("class_id",classId)
      .eq("target_kind","new_memorization").lte("due_on",through)
      .order("due_on").order("id").range(offset,offset+499);
    if(error)throw error;
    const page=(data??[]) as {id:string;student_id:string;assigned_on:string;due_on:string;status:string;target_kind:string;surah_number:number;ayah_start:number;ayah_end:number;notes:string|null}[];
    rows.push(...page.map(t=>({id:t.id,studentId:t.student_id,assignedOn:t.assigned_on,dueOn:t.due_on,status:t.status,kind:t.target_kind,surahNumber:t.surah_number,ayahStart:t.ayah_start,ayahEnd:t.ayah_end,notes:t.notes??""})));
    if(page.length<500)break;
  }
  return rows;
}

/** Confirm an actual missed passage, using existing target storage and server-side idempotency. */
export async function confirmCatchupAbsence(schoolId:string,branchId:string,classId:string,absence:CatchupAbsence,surahNumber:number,ayahStart:number,ayahEnd:number):Promise<string> {
  const {data,error}=await getSupabaseClient().rpc("confirm_hifz_absence_target",{
    target_school_id:schoolId,target_branch_id:branchId,target_class_id:classId,
    target_session_id:absence.sessionId,target_student_id:absence.studentId,
    target_surah_number:surahNumber,target_ayah_start:ayahStart,target_ayah_end:ayahEnd
  });
  if(error)throw error;
  if(typeof data!=="string"||!data)throw new Error("HIFZ_ABSENCE_CONFIRMATION_INVALID");
  return data;
}
