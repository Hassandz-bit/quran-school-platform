import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { getGuardianPhoneSettings, saveGuardianPhoneSettings, testGuardianPhoneNotification, type GuardianPhoneSettings } from "@/lib/guardian-push";
import { isNativeAndroid } from "@/lib/native-app";

export default function GuardianPhonePushSettings({ enabled }: { enabled: boolean }) {
  const [settings, setSettings] = useState<GuardianPhoneSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    let active = true;
    void getGuardianPhoneSettings().then(data => { if (active) setSettings(data); }).catch(() => { if (active) setMessage("تعذر تحميل إعدادات الإشعارات. أعد فتح الصفحة."); });
    return () => { active = false; };
  }, []);
  const update = async (key: keyof Omit<GuardianPhoneSettings, "publicKey">, value: boolean) => {
    if (!settings || busy) return;
    setBusy(true); setMessage("");
    const next = { ...settings, [key]: value };
    try { await saveGuardianPhoneSettings(next); setSettings(next); setMessage("حُفظت إعدادات إشعارات الهاتف."); }
    catch { setMessage("تعذر حفظ الإعدادات. حاول مرة أخرى."); }
    finally { setBusy(false); }
  };
  const test = async () => {
    if (!settings) return;
    setBusy(true);
    try { await testGuardianPhoneNotification(settings); setMessage("أُرسل اختبار العرض على هذا الجهاز. إذا لم تسمع الصوت فتحقق من وضع الصامت وإعدادات إشعارات الهاتف."); }
    catch { setMessage("تعذر عرض الإشعار التجريبي. تحقق من السماح بالإشعارات."); }
    finally { setBusy(false); }
  };
  return <div className="mt-5 space-y-3 border-t border-emerald-100 pt-4">
    <h3 className="font-bold text-[#173B2D]">إعدادات إشعارات الهاتف</h3>
    {settings && <>
      <div className="grid gap-3 sm:grid-cols-2">
        {([
          ["attendance", "تنبيهات الغياب"], ["learning", "تنبيهات الحفظ والمراجعة"],
          ["messages", "رسائل المدرسة"], ["sound", "صوت التنبيه"], ["details", "إظهار اسم الطالب وتفاصيل التنبيه"],
        ] as const).map(([key, label]) => <label key={key} className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-lg border border-gray-200 px-3 py-2 text-sm">
          <span>{label}</span><input type="checkbox" checked={settings[key]} disabled={busy} onChange={e => void update(key,e.target.checked)} className="size-5 accent-emerald-700" />
        </label>)}
      </div>
      <p className="text-xs leading-6 text-gray-500">يُستخدم صوت الهاتف المعتاد. يتحكم الهاتف في الصوت والاهتزاز والظهور على شاشة القفل. إعدادات الأنواع والخصوصية تطبق على أجهزتك المشتركة.</p>
      <Button type="button" variant="outline" disabled={(!enabled && !isNativeAndroid()) || busy} onClick={() => void test()}>اختبار العرض والصوت</Button>
      <p className="text-xs text-gray-500">هذا الزر يختبر العرض على الجهاز؛ وصول تنبيه حقيقي يُتحقق منه بعد حفظ المعلم لسجل جديد.</p>
    </>}
    {message && <p role="status" className="text-sm text-[#173B2D]">{message}</p>}
  </div>;
}
