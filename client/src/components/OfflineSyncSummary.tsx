import { useEffect, useState } from "react";
import { listOfflineAttendanceDrafts } from "@/lib/attendance-offline";
import { listTeacherMemorizationDrafts } from "@/lib/teacher-offline";
import { groupLocalSyncReview, summarizeLocalSync } from "@/lib/offline-sync-summary";

export default function OfflineSyncSummary({ userId, schoolId }: { userId: string; schoolId: string }) {
  const [counts, setCounts] = useState<ReturnType<typeof summarizeLocalSync> | null>(null);
  const [reviewRows, setReviewRows] = useState<ReturnType<typeof groupLocalSyncReview>>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    let generation = 0;
    const refresh = async () => {
      const current = ++generation;
      setCounts(null);
      setReviewRows([]);
      setFailed(false);
      try {
        const [attendance, memorization] = await Promise.all([
          listOfflineAttendanceDrafts(userId),
          listTeacherMemorizationDrafts(userId),
        ]);
        if (active && current === generation) {
          setCounts(summarizeLocalSync(userId, schoolId, attendance, memorization));
          setReviewRows(groupLocalSyncReview(userId, schoolId, attendance, memorization));
        }
      } catch {
        if (active && current === generation) setFailed(true);
      }
    };
    void refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    return () => {
      active = false;
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [userId, schoolId]);

  return (
    <section className="rounded-xl border border-gray-200 bg-white p-4" aria-live="polite">
      <h2 className="font-bold">مركز المزامنة المحلية</h2>
      <p className="mt-1 text-sm text-gray-600">العدادات تخص حسابك ومدرستك على هذا الجهاز فقط، ولا تؤكد وصول البيانات إلى الخادم.</p>
      {failed ? (
        <p role="alert" className="mt-3 text-sm text-red-700">تعذر قراءة حالة المزامنة؛ لا يمكن تأكيد عدد المسودات.</p>
      ) : !counts ? (
        <p className="mt-3 text-sm text-gray-600">جارٍ استرجاع البيانات المحلية...</p>
      ) : (
        <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-5">
          <div className="rounded-lg bg-gray-50 p-3"><dt className="text-xs">مسودات الحضور</dt><dd className="text-xl font-bold">{counts.attendance}</dd></div>
          <div className="rounded-lg bg-gray-50 p-3"><dt className="text-xs">مسودات الحفظ والمراجعة</dt><dd className="text-xl font-bold">{counts.memorization}</dd></div>
          <div className="rounded-lg bg-gray-50 p-3"><dt className="text-xs">مسودات غير مرسلة</dt><dd className="text-xl font-bold">{counts.local}</dd></div>
          <div className="rounded-lg bg-amber-50 p-3"><dt className="text-xs">بانتظار المزامنة</dt><dd className="text-xl font-bold">{counts.queued}</dd></div>
          <div className="rounded-lg bg-red-50 p-3"><dt className="text-xs">تحتاج إلى مراجعة</dt><dd className="text-xl font-bold">{counts.review}</dd></div>
        </dl>
      )}
      {counts && reviewRows.length > 0 && <div className="mt-4 space-y-2">
        <h3 className="text-sm font-semibold">تفاصيل المسودات المتعثرة</h3>
        {reviewRows.map(row => <div key={JSON.stringify([row.module,row.branchId,row.classId,row.date,row.state])} className="rounded-lg border p-3 text-sm">
          <div className="flex flex-wrap justify-between gap-2">
            <strong>{row.module === "attendance" ? "الحضور" : "الحفظ والمراجعة"} · {row.date}</strong>
            <span>{row.state === "failed" ? "تعذر الإرسال" : "تحتاج إلى مراجعة"} ({row.count})</span>
          </div>
          <p className="mt-1 break-all text-xs text-gray-600" dir="ltr">{row.classId}</p>
        </div>)}
      </div>}
    </section>
  );
}
