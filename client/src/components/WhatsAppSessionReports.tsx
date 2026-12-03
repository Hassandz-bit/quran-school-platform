import { useState } from "react";
import { MessageCircle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { classSessionMessage, individualSessionMessage, loadWhatsAppSessionReports, whatsappDraftUrl } from "@/lib/whatsapp-session";

type Props = { schoolId: string; branchId: string; classId: string; date: string; schoolName: string; className: string };
export default function WhatsAppSessionReports(props: Props) {
  const [data,setData] = useState<Awaited<ReturnType<typeof loadWhatsAppSessionReports>> | null>(null);
  const [loading,setLoading] = useState(false);
  const [error,setError] = useState(false);
  const [selection,setSelection] = useState("");
  const [includeNotes,setIncludeNotes] = useState(false);
  const [confirmed,setConfirmed] = useState(false);
  const [opened,setOpened] = useState<string[]>([]);
  const load = async () => {
    setLoading(true); setError(false); setData(null); setSelection(""); setConfirmed(false); setIncludeNotes(false); setOpened([]);
    try { setData(await loadWhatsAppSessionReports(props)); } catch { setError(true); } finally { setLoading(false); }
  };
  const student = data?.reports.find(row => row.id === selection);
  const group = selection === "group";
  const message = data && group ? classSessionMessage(props.schoolName,props.className,props.date,data.reports) : data && student ? individualSessionMessage(props.schoolName,props.date,student,data.quranAllowed,includeNotes) : "";
  return <section className="space-y-3 rounded-2xl border border-[#DCE7DF] bg-white p-4" dir="rtl">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 font-bold text-[#0B4738]"><MessageCircle size={20}/>تقارير واتساب</h2>
      <Button type="button" variant="outline" disabled={loading} onClick={() => void load()}><RefreshCw size={15}/>{loading ? "جارٍ التحميل..." : "تجهيز رسائل الحصة"}</Button>
    </div>
    <p className="text-xs leading-6 text-gray-600">تُستخدم السجلات المحفوظة فقط. راجع المستلم والرسالة قبل فتح واتساب؛ الإرسال يتم يدويًا من التطبيق.</p>
    {error && <p role="alert" className="text-sm text-red-700">تعذر تجهيز الرسائل. تحقق من الاتصال والصلاحيات.</p>}
    {data && <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 rounded-lg bg-[#F5F8F5] p-3 text-sm"><span>الأرقام المتاحة: {data.reports.filter(row=>row.phone).length}/{data.reports.length}</span><span>تم فتح المسودات: {opened.length}</span></div>
      <label className="block text-sm font-bold">اختيار المستلم
        <select value={selection} onChange={e=>{setSelection(e.target.value);setConfirmed(false);setIncludeNotes(false);}} className="mt-1 block w-full rounded-lg border bg-white p-2">
          <option value="">اختر ولي الأمر</option><option value="group">ملخص الحلقة العام</option>
          {data.reports.map(row=><option key={row.id} value={row.id}>{row.name} — {row.guardian || "—"}{row.phone ? "" : " (رقم غير متاح)"}</option>)}
        </select>
      </label>
      {student && <p className="text-sm text-gray-600" dir="ltr">{student.phone ? "+"+student.phone : "—"}</p>}
      {student && student.notes.length > 0 && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={includeNotes} onChange={e=>{setIncludeNotes(e.target.checked);setConfirmed(false);}}/>إضافة الملاحظات بعد مراجعتها</label>}
      {message && <>
        <pre className="whitespace-pre-wrap break-words rounded-xl border bg-[#F5F8F5] p-3 font-sans text-sm leading-7">{message}</pre>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>راجعت محتوى الرسالة والمستلم</label>
        {(group || student?.phone) && confirmed ? <a className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#0B4738] px-4 font-bold text-white" href={whatsappDraftUrl(message,group ? undefined : student!.phone!)} target="_blank" rel="noopener noreferrer" onClick={()=>setOpened(prev=>prev.includes(selection)?prev:[...prev,selection])}><MessageCircle size={18}/>فتح واتساب</a> : <Button disabled type="button">فتح واتساب</Button>}
      </>}
      <p className="text-xs text-gray-500">فتح المسودة لا يعني إرسال الرسالة أو تسليمها.</p>
    </div>}
  </section>;
}
