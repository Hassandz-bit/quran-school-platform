import { Link } from "wouter";
import { useAuth } from "@/contexts/AuthContext";
import { sessionHref } from "@/lib/teacher-session";
export default function TeacherSessionReturn({branchId,classId,date,disabled}:{branchId:string;classId:string;date:string;disabled:boolean}) {
  const {activeRoleCodes, authorizationLoading, authorizationError} = useAuth();
  if (authorizationLoading || authorizationError || !activeRoleCodes?.includes("teacher") || !branchId || !classId || !date) return null;
  return <div className="mb-3">
    {disabled ? <p className="text-xs text-gray-500">احفظ التعديلات قبل العودة إلى مركز الحصة.</p> :
      <Link href={sessionHref("/attendance/session",branchId,classId,date)} className="inline-block rounded-lg border bg-white px-3 py-2 text-sm font-semibold text-emerald-900">العودة إلى مركز الحصة</Link>}
  </div>;
}
