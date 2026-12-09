import { PerformanceAwardCard, type PerformanceAward } from "@/components/PerformanceBadges";
import { useEffect,useState } from "react";
import { Award,Printer,RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useAuth } from "@/contexts/AuthContext";
import { useLocale } from "@/contexts/LocaleContext";
import { getSupabaseClient } from "@/lib/supabase";
import { headings,printExcellenceCertificate,type Certificate } from "@/lib/excellence-certificate";

export default function ParentExcellenceCertificates(){
 const {user}=useAuth();const {locale,direction}=useLocale();const ar=locale==="ar";
 const tr=(a:string,b:string)=>ar?a:b;
 const [badges,setBadges]=useState<PerformanceAward[]>([]);const [badgeError,setBadgeError]=useState(false);
 const [items,setItems]=useState<Certificate[]>([]);
 const [status,setStatus]=useState<"loading"|"ready"|"error">("loading");
 const [retry,setRetry]=useState(0);const [printError,setPrintError]=useState(false);
 useEffect(()=>{
  let active=true;setItems([]);setBadges([]);setBadgeError(false);setStatus("loading");
  if(!user?.id){setStatus("error");return;}
  void(async()=>{try{
   const {data,error}=await getSupabaseClient().rpc("get_my_excellence_certificates");
   if(error||!Array.isArray(data))throw error??new Error("invalid");
   if(active){setItems(data as Certificate[]);setStatus("ready");}
  }catch{if(active)setStatus("error");}})();
  void(async()=>{try{const {data,error}=await getSupabaseClient().rpc("get_my_performance_badges");if(error||!Array.isArray(data))throw error??new Error("invalid");if(active)setBadges(data as PerformanceAward[]);}catch{if(active)setBadgeError(true);}})();
  return()=>{active=false;};
 },[user?.id,retry]);
 return <section dir={direction} className="mx-auto max-w-5xl space-y-4 p-2 sm:p-5">
  <header className="rounded-3xl bg-[#064638] p-5 text-white"><Award className="mb-3 text-amber-200" size={36}/><h1 className="text-2xl font-bold">{tr("شهادات أبنائي","My children's certificates")}</h1><p className="mt-2 text-sm text-emerald-50">{tr("إنجازات تستحق الاحتفاء","Achievements worth celebrating")}</p></header>
  <h2 className="text-lg font-bold">{tr("شارات أبنائي","My children’s badges")}</h2>
  {badgeError?<p role="alert" className="text-sm">{tr("تعذر تحميل الشارات.","Unable to load badges.")}</p>:<div className="grid gap-3 md:grid-cols-2">{badges.map(b=><PerformanceAwardCard key={b.id} award={b} ar={ar}/>)}</div>}
  <h2 className="text-lg font-bold">{tr("شهادات أبنائي","My children’s certificates")}</h2>
  {status==="loading"&&<p role="status">{tr("جارٍ التحميل…","Loading…")}</p>}
  {status==="error"&&<Card className="space-y-3 p-4"><p role="alert">{tr("تعذر تحميل الشهادات.","Unable to load certificates.")}</p><Button variant="outline" onClick={()=>setRetry(n=>n+1)}><RefreshCw size={16}/>{tr("إعادة المحاولة","Retry")}</Button></Card>}
  {status==="ready"&&items.length===0&&<Card className="p-6 text-center">{tr("لا توجد شهادات معتمدة لأبنائك بعد.","No approved certificates for your children yet.")}</Card>}
  {printError&&<p role="alert">{tr("اسمح بالنوافذ المنبثقة للطباعة.","Allow pop-ups for printing.")}</p>}
  <div className="grid gap-4 md:grid-cols-2">{items.map(c=><Card key={c.id} className="space-y-3 p-3"><div className="rounded-xl border-4 border-double border-[#b99a43] bg-[#fffcf0] p-5 text-center text-[#124638]"><Award className="mx-auto mb-3 text-amber-600" size={36}/><p>{c.schoolName}</p><h2 className="my-3 text-lg font-bold">{c.award==="participation"?tr("شهادة مشاركة","Participation certificate"):headings[c.kind]?.[ar?0:1]}</h2><p className="font-bold">{c.studentName}</p><p className="my-2 text-sm">{c.raceTitle}</p><p>{c.award==="winner"?tr("المركز ","Rank ")+c.rank:tr("تقديرًا لمشاركته","In recognition of participation")}</p><p className="mt-3 break-all text-xs">{c.id}</p></div><Button className="w-full" onClick={()=>setPrintError(!printExcellenceCertificate(c,ar))}><Printer size={16}/>{tr("طباعة أو حفظ PDF","Print or save PDF")}</Button></Card>)}</div>
 </section>;
}
