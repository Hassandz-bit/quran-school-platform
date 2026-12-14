import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import { useLocation, useSearch } from "wouter";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { getSupabaseClient } from "@/lib/supabase";
import { isPaperWebAvailable } from "@/lib/paper-web-only";
import { safePage, openWork, importKey, type WebWork } from "@/lib/web-work";

const Work = createContext<WebWork|null>(null);
export const useWork = () => useContext(Work);

async function loadWork(userId:string,scope:string,signal:AbortSignal,warn:()=>void){
  const db=getSupabaseClient();
  const read=()=>db.from("web_draft_keys").select("material").eq("profile_id",userId).abortSignal(signal).maybeSingle();
  let result=await read();
  if(!result.error && !result.data){
    const {error}=await db.from("web_draft_keys").insert({profile_id:userId}).abortSignal(signal);
    if(error&&error.code!=="23505")throw error;
    result=await read();
  }
  if(!result.data?.material)throw Error("draft_key_unavailable");
  return openWork(scope,await importKey(result.data.material),window.localStorage,warn);
}

export function WebWorkProvider({children}:{children:ReactNode}){
  const {user,school,activeRoleCodes,membership,loading,authorizationLoading,isPasswordRecovery}=useAuth();
  const userId=user?.id;
  const scope=isPaperWebAvailable()&&userId&&!isPasswordRecovery ?
    [userId,school?.id??"-",membership?.id??"-",...activeRoleCodes.slice().sort()].join(":"):"";
  const [loaded,setLoaded]=useState<{scope:string;work:WebWork|null}>();
  useEffect(()=>{
    if(!scope||!userId){setLoaded(undefined);return;}
    if(loading||authorizationLoading||loaded?.scope===scope)return;
    const controller=new AbortController();
    let active=true;
    const warn=()=>toast.warning("تعذّر حفظ المسودة على هذا الجهاز. احفظ عملك قبل المغادرة.",{id:"work-storage"});
    const timer=setTimeout(()=>controller.abort(),5000);
    void loadWork(userId,scope,controller.signal,warn)
      .then(work=>{if(active)setLoaded({scope,work});})
      .catch(()=>{if(active){setLoaded({scope,work:null});if(navigator.onLine)warn();}})
      .finally(()=>clearTimeout(timer));
    return ()=>{active=false;clearTimeout(timer);controller.abort();};
  },[scope,userId,loading,authorizationLoading,loaded?.scope]);
  if(scope&&loaded?.scope!==scope&&navigator.onLine)
    return <main className="grid min-h-screen place-items-center" role="status">جارٍ فتح مساحة العمل…</main>;
  return <Work.Provider key={scope} value={loaded?.scope===scope?loaded.work:null}>{children}</Work.Provider>;
}

// Only explicitly opted-in state is persisted. Never replay clicks, submit
// forms, persist passwords, or reconstruct permission and confirmation flags.
export function usePageWork(){
  const work=useWork();
  const path=typeof window==="undefined"?"":safePage(window.location.pathname);
  return useMemo(()=>({
    get:<T,>(field:string)=>work?.read<T>(path,field),
    put:(field:string,value:unknown)=>work?.write(path,field,value),
    clear:()=>work?.clear(path),
    enabled:Boolean(work&&path),
  }),[work,path]);
}

export function useWorkState<T>(field:string,initial:T|(()=>T),enabled=true){
  const page=usePageWork();
  const state=useState<T>(()=>{
    const restored=enabled?page.get<T>(field):undefined;
    return restored!==undefined ? restored : typeof initial==="function"?(initial as ()=>T)():initial;
  });
  const value=state[0];
  useLayoutEffect(()=>{if(enabled)page.put(field,value);},[page,field,value,enabled]);
  return state;
}

// Mounted inside authorized layouts. Never store the login, invitation,
// password recovery, redirect or denied screens as a return destination.
export function useRememberPage(){
  const work=useWork();
  const [path]=useLocation();
  const query=useSearch();
  useEffect(()=>{
    const page=safePage(path,query);
    if(!work||!page)return;
    work.write("@","last",page);
    const top=work.read<number>(page,"@scroll")??0;
    let restoring=top>0;
    const restore=()=>{
      if(!restoring)return;
      if(document.documentElement.scrollHeight-window.innerHeight>=top){
        restoring=false;window.scrollTo(0,top);
      }
    };
    const observer=new ResizeObserver(restore);
    if(restoring)observer.observe(document.body);
    const finish=()=>{restoring=false;observer.disconnect();};
    const timeout=window.setTimeout(finish,6000);
    let timer=0;
    const save=()=>{if(!restoring)work.write(page,"@scroll",window.scrollY);};
    const scroll=()=>{clearTimeout(timer);timer=window.setTimeout(save,160);};
    window.addEventListener("scroll",scroll,{passive:true});
    window.addEventListener("pagehide",save);
    window.addEventListener("wheel",finish,{passive:true});
    window.addEventListener("touchstart",finish,{passive:true});
    return ()=>{
      clearTimeout(timer);clearTimeout(timeout);observer.disconnect();
      window.removeEventListener("scroll",scroll);
      window.removeEventListener("pagehide",save);
      window.removeEventListener("wheel",finish);
      window.removeEventListener("touchstart",finish);
    };
  },[work,path,query]);
}
