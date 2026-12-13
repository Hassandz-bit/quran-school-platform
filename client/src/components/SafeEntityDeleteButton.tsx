import { useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useLocale } from "@/contexts/LocaleContext";
import { useAuth } from "@/contexts/AuthContext";
import { getSupabaseClient } from "@/lib/supabase";
import { toast } from "sonner";
import { useAcademicLifecycleAvailability } from "@/hooks/useAcademicLifecycleAvailability";

type EntityKind = "student" | "teacher" | "class" | "branch";
type Preview = { canDelete: boolean; blockers: string[]; name: string };
type Props = { schoolId: string; kind: EntityKind; entityId: string; name: string; onDeleted: () => void };
const labels: Record<EntityKind, [string,string]> = {
 student:["التلميذ","student"],teacher:["المعلم","teacher"],class:["الحلقة","class"],branch:["الفرع","branch"],
};
const blockers: Record<string,[string,string]> = {
 HISTORICAL_REFERENCES:["توجد مراجع تاريخية أو كشوف ورقية مرتبطة بهذا العنصر. استخدم الأرشفة بدل الحذف.","Historical references or paper sheets exist for this entity. Archive instead of deleting."],
 SUBSCRIPTION_RESTRICTED:["الحذف غير متاح ضمن حالة الاشتراك الحالية.","Deletion is unavailable under the current subscription status."],
 MAIN_BRANCH:["لا يمكن حذف الفرع الرئيسي.","The main branch cannot be deleted."],
 LINKED_ACCOUNT:["المعلم مرتبط بحساب مستخدم. يجب معالجة الحساب أولًا.","This teacher has a linked account. Resolve the account first."],
 STUDENT_PHOTO:["توجد صورة للتلميذ. أزل الصورة من ملفه أولًا.","Remove the student photo from their record first."],
 LINKED_RECORDS:["توجد سجلات أو عناصر مرتبطة. انقلها أو أرشف العنصر بدل فقدان السجلات.","Related records exist. Reassign them or archive the entity instead of losing history."],
};
export default function SafeEntityDeleteButton(props:Props) {
 const {user,school,isSchoolAdmin,activeRoleCodes,authorizationLoading,authorizationError}=useAuth();
 const available=useAcademicLifecycleAvailability();
 if(!available)return null;
 if(Capacitor.isNativePlatform()||Capacitor.getPlatform()!=="web")return null;
 if(authorizationLoading||authorizationError||!user?.id||school?.id!==props.schoolId||(!isSchoolAdmin&&!activeRoleCodes?.includes("branch_manager")))return null;
 // A new actor/school/entity must always start with a new preview and confirmation.
 return <ScopedDeleteButton key={JSON.stringify([user.id,props.schoolId,props.kind,props.entityId])} {...props}/>;
}
function ScopedDeleteButton({schoolId,kind,entityId,name,onDeleted}:Props) {
 const {locale}=useLocale(); const ar=locale==="ar";
 const [open,setOpen]=useState(false);
 const [preview,setPreview]=useState<Preview|null>(null);
 const [reason,setReason]=useState("");
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const generation=useRef(0);
 const saving=useRef(false);
 useEffect(()=>()=>{generation.current++;},[]);
 const args={target_school_id:schoolId,target_kind:kind,target_id:entityId};
 const check=async()=>{
  if(saving.current||!navigator.onLine)return;
  const token=++generation.current;
  setOpen(true);setPreview(null);setReason("");setError("");setBusy(true);
  try{
   const {data,error}=await getSupabaseClient().rpc("preview_academic_entity_deletion",args);
   if(error)throw error;
   if(!data||typeof data.canDelete!=="boolean"||!Array.isArray(data.blockers)||!data.blockers.every((code:unknown)=>typeof code==="string")||typeof data.name!=="string"||(data.canDelete&&data.blockers.length!==0))throw new Error("INVALID_PREVIEW");
   if(token===generation.current)setPreview(data as Preview);
  }catch{
   if(token===generation.current)setError(ar?"تعذر التحقق من إمكانية الحذف أو لا تملك الصلاحية. لم يحذف شيء.":"Unable to verify deletion eligibility or permission. Nothing was deleted.");
  }finally{if(token===generation.current)setBusy(false);}
 };
 const confirm=async()=>{
  if(!navigator.onLine||saving.current||busy||!preview?.canDelete||preview.blockers.length!==0||!reason.trim()||reason.trim().length>500)return;
  saving.current=true;setBusy(true);setError("");
  const token=generation.current;
  try{
   const {data,error}=await getSupabaseClient().rpc("delete_unused_academic_entity",{...args,target_reason:reason.trim()});
   if(error)throw error;
   if(data!==true)throw new Error("DELETE_NOT_CONFIRMED");
   if(token===generation.current){setOpen(false);toast.success(ar?"تم الحذف بنجاح.":"Deleted successfully.");onDeleted();}
  }catch{
   if(token===generation.current){setPreview(null);setError(ar?"تعذر الحذف. قد تكون هناك سجلات مرتبطة حديثًا أو تغيرت الصلاحيات. حدّث القائمة وحاول مجددًا.":"Deletion was not confirmed. Related records or permissions may have changed. Refresh and try again.");}
  }finally{if(token===generation.current){saving.current=false;setBusy(false);}}
 };
 return <>
  <Button type="button" variant="outline" size="sm" className="text-red-700 border-red-200" aria-label={(ar?"حذف ":"Delete ")+name}
   disabled={!navigator.onLine} onClick={e=>{e.stopPropagation();void check();}} onKeyDown={e=>e.stopPropagation()}>
   <Trash2 size={14}/>{ar?"حذف":"Delete"}
  </Button>
  <Dialog open={open} onOpenChange={next=>{if(saving.current)return;if(!next){generation.current++;setBusy(false);}setOpen(next);}}>
   <DialogContent onClick={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()}>
    <DialogHeader><DialogTitle>{ar?"حذف "+labels[kind][0]:"Delete "+labels[kind][1]}</DialogTitle>
     <DialogDescription>{preview?.name||name} — {ar?"لا يمكن التراجع عن الحذف النهائي.":"Permanent deletion cannot be undone."}</DialogDescription>
    </DialogHeader>
    {busy&&<p role="status" className="text-sm">{ar?"جارٍ التحقق أو التنفيذ...":"Checking or processing..."}</p>}
    {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
    {preview&&!preview.canDelete&&<div role="alert" className="space-y-2 text-sm text-amber-800">{preview.blockers.map(code=><p key={code}>{blockers[code]?.[ar?0:1]??(ar?"الحذف غير متاح لهذا السجل.":"Deletion is unavailable for this record.")}</p>)}</div>}
    {preview?.canDelete&&<label className="text-sm font-medium">{ar?"سبب الحذف (إلزامي)":"Deletion reason (required)"}
     <textarea className="mt-2 w-full rounded-md border p-2" maxLength={500} rows={3} value={reason} onChange={e=>setReason(e.target.value)} disabled={busy}/>
    </label>}
    <div className="flex flex-wrap justify-end gap-2">
     <Button type="button" variant="outline" disabled={saving.current} onClick={()=>{generation.current++;setOpen(false);setBusy(false);}}>{ar?"إلغاء":"Cancel"}</Button>
     {preview?.canDelete&&<Button type="button" variant="destructive" disabled={busy||!navigator.onLine||!reason.trim()} onClick={()=>void confirm()}>{ar?"تأكيد الحذف النهائي":"Confirm permanent deletion"}</Button>}
    </div>
   </DialogContent>
  </Dialog>
 </>;
}
