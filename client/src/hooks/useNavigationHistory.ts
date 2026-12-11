import { useEffect,useRef } from "react";
import { useLocation,useSearch } from "wouter";
import { overlayState,shouldDismissOverlay,canConsumeOverlay,readNavigationTab,navigationTabPath,previousPath,canReturnTo } from "@/lib/navigation-history";

const activeOverlays=new Set<string>();
let serial=0;
/** A Back action dismisses only the top overlay; normal close consumes its entry.
 * If navigation has already happened, never go back from the new page. */
export function useOverlayHistory(open:boolean,onDismiss:()=>void){
 const dismiss=useRef(onDismiss);dismiss.current=onDismiss;
 useEffect(()=>{
  if(!open||typeof window==="undefined")return;
  const id="overlay-"+Date.now()+"-"+(++serial),url=window.location.href;
  activeOverlays.add(id);
  try{window.history.pushState(overlayState(window.history.state,id,activeOverlays),"",url);}
  catch{activeOverlays.delete(id);return;}
  const onPop=()=>{if(shouldDismissOverlay(window.history.state,id))dismiss.current();};
  window.addEventListener("popstate",onPop);
  return()=>{
   activeOverlays.delete(id);
   window.removeEventListener("popstate",onPop);
   // Defer until synchronous save/close/navigation callbacks have completed.
   queueMicrotask(()=>{
    if(canConsumeOverlay(window.history.state,id,url,window.location.href))window.history.back();
   });
  };
 },[open]);
}
export function useNavigationTab<T extends string>(allowed:readonly T[],fallback:T){
 const [path,navigate]=useLocation();
 const search=useSearch();
 const tab=readNavigationTab(search,allowed,fallback);
 const setTab=(next:T)=>{
  if(!allowed.includes(next)||next===tab)return;
  navigate(navigationTabPath(path,window.location.search,next,window.location.hash));
 };
 return [tab,setTab] as const;
}
export function useInternalBack(){
 const [,navigate]=useLocation();
 return (fallback:string)=>{
  const current=window.location.pathname+window.location.search+window.location.hash;
  if(canReturnTo(previousPath(window.history.state),current))window.history.back();
  else navigate(fallback,{replace:true});
 };
}
