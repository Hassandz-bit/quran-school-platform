import {useEffect,useState} from "react";
import {getSupabaseClient} from "@/lib/supabase";
export type AcademicAction="attendance"|"memorization";
export function useRegularAcademicWriteAccess({userId,schoolId,branchId,classId,date,action,classCanManage,teacherOfflineEligible}:{userId:string|undefined;schoolId:string|undefined;branchId:string;classId:string;date:string;action:AcademicAction;classCanManage:boolean;teacherOfflineEligible:boolean}){
 const key=JSON.stringify([userId,schoolId,branchId,classId,date,action]);
 const [state,setState]=useState<{key:string;allowed:boolean}|null>(null);
 useEffect(()=>{
  let live=true,running=false;
  if(!userId||!schoolId||!branchId||!classId||!date||!classCanManage)return;
  const refresh=async()=>{
   if(!live||running)return;
   // Cached role/class rights are for capture only. Every server write rechecks the actual session.
   if(!navigator.onLine){setState({key,allowed:teacherOfflineEligible});return;}
   running=true;
   try{
    const {data,error}=await getSupabaseClient().rpc("get_my_regular_academic_write_access",{target_school_id:schoolId,target_branch_id:branchId,target_class_id:classId,target_session_date:date,target_action:action});
    if(error)throw error;
    if(live)setState({key,allowed:data===true});
   }catch{
    // Do not convert a permission failure into an offline permission.
    if(live)setState({key,allowed:!navigator.onLine&&teacherOfflineEligible});
   }finally{running=false;}
  };
  const trigger=()=>void refresh();
  trigger();const timer=window.setInterval(trigger,15000);
  window.addEventListener("focus",trigger);window.addEventListener("online",trigger);window.addEventListener("offline",trigger);
  return()=>{live=false;window.clearInterval(timer);window.removeEventListener("focus",trigger);window.removeEventListener("online",trigger);window.removeEventListener("offline",trigger);};
 },[key,userId,schoolId,branchId,classId,date,action,classCanManage,teacherOfflineEligible]);
 return classCanManage&&!!userId&&state?.key===key&&state.allowed;
}
