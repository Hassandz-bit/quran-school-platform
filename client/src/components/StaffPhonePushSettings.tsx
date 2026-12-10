import {useEffect,useState} from "react";
import {BellRing,Volume2} from "lucide-react";
import {Button} from "@/components/ui/button";
import {useLocale} from "@/contexts/LocaleContext";
import {getStaffWebPushState,enableStaffWebPush,disableStaffWebPush,saveStaffWebPushSound,testStaffWebPush,type StaffPushContext,type StaffPushState} from "@/lib/staff-web-push";
export default function StaffPhonePushSettings({context,userId}:{context:StaffPushContext;userId:string}){
 const {locale}=useLocale();const ar=locale==="ar";const tr=(a:string,b:string)=>ar?a:b;
 const [state,setState]=useState<StaffPushState|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 useEffect(()=>{let live=true;setState(null);setMessage("");void getStaffWebPushState(context).then(s=>{if(live)setState(s);}).catch(()=>{if(live){setState({status:"unconfigured",sound:true});}});return()=>{live=false;};},[context,userId]);
 const toggle=async()=>{if(busy||!state)return;setBusy(true);setMessage("");try{
  const next=state.status==="enabled"?await disableStaffWebPush(context,userId):await enableStaffWebPush(context,userId);setState(next);
  setMessage(next.status==="enabled"?tr("تم تفعيل إشعارات الجهاز.","Device notifications enabled."):next.status==="available"?tr("تم إيقاف إشعارات هذه البوابة على الجهاز.","Device notifications for this portal disabled."):tr("تحقق من إذن الإشعارات وإعدادات الجهاز.","Check notification permission and device settings."));
 }catch{setMessage(tr("تعذر تغيير إشعارات الجهاز. تحقق من الاتصال والإذن ثم أعد المحاولة.","Could not change device notifications. Check connectivity and permission, then retry."));}finally{setBusy(false);}};
 const sound=async(next:boolean)=>{if(busy||!state)return;setBusy(true);setMessage("");try{await saveStaffWebPushSound(context,userId,next);setState({...state,sound:next});}catch{setMessage(tr("تعذر حفظ إعداد الصوت.","Could not save the sound setting."));}finally{setBusy(false);}};
 const test=async()=>{if(busy||!state)return;setBusy(true);setMessage("");try{await testStaffWebPush(state.sound);setMessage(tr("تم عرض إشعار تجريبي محلي. لا يؤكد وصول الإشعارات الحقيقية.","A local test notification was displayed. This does not verify actual delivery."));}catch{setMessage(tr("تعذر عرض إشعار الاختبار.","Could not display the test notification."));}finally{setBusy(false);}};
 if(state?.status==="unsupported")return null;
 const enabled=state?.status==="enabled";
 return <section className="space-y-3 rounded-xl border bg-background p-4">
  <h2 className="flex items-center gap-2 font-bold"><BellRing size={19}/>{tr("إشعارات الجهاز عند إغلاق المنصة","Device notifications when the platform is closed")}</h2>
  <p className="text-xs text-muted-foreground">{tr("تظهر إشعارات عامة دون تفاصيل حساسة. يتحكم نظام الجهاز في الصوت ووضع الصامت. إعداد الصوت هنا مستقل عن زر الصوت داخل المنصة.","Generic notifications omit sensitive details. The operating system controls sound and silent mode. This sound setting is separate from the in-app chime.")}</p>
  {!state&&<p className="text-sm text-muted-foreground">{tr("جارٍ التحقق من إعدادات الإشعارات.","Checking notification settings.")}</p>}
  {state?.status==="denied"&&<p className="text-sm text-muted-foreground">{tr("الإشعارات محظورة في المتصفح. اسمح بها من إعدادات الموقع.","Notifications are blocked. Allow them in site settings.")}</p>}
  {state?.status==="unconfigured"&&<p className="text-sm text-muted-foreground">{tr("إشعارات الجهاز غير متاحة حاليًا.","Device notifications are currently unavailable.")}</p>}
  {(state?.status==="available"||enabled)&&<div className="flex flex-wrap gap-2"><Button variant="outline" disabled={busy} onClick={()=>void toggle()}>{enabled?tr("إيقاف إشعارات الجهاز","Disable device notifications"):tr("تفعيل إشعارات الجهاز","Enable device notifications")}</Button>{enabled&&<Button variant="outline" disabled={busy} onClick={()=>void test()}>{tr("اختبار صوت الجهاز","Test device sound")}</Button>}</div>}
  {enabled&&<label className="flex items-center gap-2 text-sm"><Volume2 size={17}/><input type="checkbox" checked={state?.sound??true} disabled={busy} onChange={e=>void sound(e.target.checked)}/>{tr("صوت إشعارات الجهاز","Device notification sound")}</label>}
  {message&&<p role="status" className="text-sm">{message}</p>}
 </section>;
}
