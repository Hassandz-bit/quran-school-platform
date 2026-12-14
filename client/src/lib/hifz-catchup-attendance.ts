import { canAccessAttendanceClass } from "./attendance";
import { getSupabaseClient } from "./supabase";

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
