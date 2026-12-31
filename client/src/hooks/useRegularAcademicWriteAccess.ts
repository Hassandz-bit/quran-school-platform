import {useEffect,useRef,useState} from "react";
import {getSupabaseClient} from "@/lib/supabase";
import {allowOfflineCapture} from "@/lib/regular-academic-access";
import {isAcademicSyncNetworkFailure} from "@/lib/academic-sync-error";
export type AcademicAction="attendance"|"memorization";
export function useRegularAcademicWriteAccess({userId,schoolId,branchId,classId,date,action,classCanManage,teacherOfflineEligible}:{userId:string|undefined;schoolId:string|undefined;branchId:string;classId:string;date:string;action:AcademicAction;classCanManage:boolean;teacherOfflineEligible:boolean}){
 const key=JSON.stringify([userId,schoolId,branchId,classId,date,action,classCanManage,teacherOfflineEligible]);
 const [state,setState]=useState<{key:string;allowed:boolean}|null>(null);
 const decisions=useRef(new Map<string,boolean>());
 useEffect(()=>{
  let live=true,request=0;
  if(!userId||!schoolId||!branchId||!classId||!date||!classCanManage)return;
  const decisionKey=JSON.stringify([userId,schoolId,branchId,classId,date,action]);
  const offlineAllowed=()=>allowOfflineCapture(teacherOfflineEligible,decisions.current.get(decisionKey)??null);
  const refresh=async()=>{
   const token=++request;
   if(!live)return;
   if(!navigator.onLine){setState({key,allowed:offlineAllowed()});return;}
   try{
    const {data,error}=await getSupabaseClient().rpc("get_my_regular_academic_write_access",{target_school_id:schoolId,target_branch_id:branchId,target_class_id:classId,target_session_date:date,target_action:action});
    if(error)throw error;
    if(live&&token===request){
     decisions.current.set(decisionKey,data===true);
     setState({key,allowed:navigator.onLine?data===true:offlineAllowed()});
    }
   }catch(error){
    if(live&&token===request){
     const transient=isAcademicSyncNetworkFailure(error,navigator.onLine);
     if(!transient)decisions.current.set(decisionKey,false);
     setState({key,allowed:!navigator.onLine&&transient&&offlineAllowed()});
    }
   }
  };
  const trigger=()=>void refresh();
  const reconnect=()=>{setState(null);trigger();};
  const visibleRefresh=()=>{if(document.visibilityState==="visible")trigger();};
  trigger();const timer=window.setInterval(visibleRefresh,15000);
  document.addEventListener("visibilitychange",visibleRefresh);
  window.addEventListener("focus",trigger);window.addEventListener("online",reconnect);window.addEventListener("offline",trigger);
  return()=>{live=false;request++;window.clearInterval(timer);document.removeEventListener("visibilitychange",visibleRefresh);window.removeEventListener("focus",trigger);window.removeEventListener("online",reconnect);window.removeEventListener("offline",trigger);};
 },[key,userId,schoolId,branchId,classId,date,action,classCanManage,teacherOfflineEligible]);
 return classCanManage&&!!userId&&state?.key===key&&state.allowed;
}
