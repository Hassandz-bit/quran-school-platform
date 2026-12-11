/** UI-only navigation metadata. Never contains credentials or academic data. */
export const OVERLAY_KEY = "qosOverlayStack";
export const PREVIOUS_KEY = "qosPreviousPath";
type State = Record<string,unknown>;
const asState = (state: unknown):State => state && typeof state === "object" && !Array.isArray(state) ? state as State : {};
export function overlayStack(state:unknown):string[]{
 const stack=asState(state)[OVERLAY_KEY];
 return Array.isArray(stack)?stack.filter((id):id is string=>typeof id==="string"):[];
}
export function overlayState(state:unknown,id:string,active:ReadonlySet<string>):State{
 return {...asState(state),[OVERLAY_KEY]:[...overlayStack(state).filter(x=>active.has(x)&&x!==id),id]};
}
export function shouldDismissOverlay(state:unknown,id:string):boolean{return !overlayStack(state).includes(id);}
export function canConsumeOverlay(state:unknown,id:string,openedUrl:string,currentUrl:string):boolean{
 const stack=overlayStack(state);return openedUrl===currentUrl&&stack[stack.length-1]===id;
}
export function readNavigationTab<T extends string>(search:string,allowed:readonly T[],fallback:T):T{
 const value=new URLSearchParams(search).get("tab");
 return allowed.includes(value as T)?value as T:fallback;
}
export function navigationTabPath(path:string,search:string,tab:string,hash=""):string{
 const params=new URLSearchParams(search);
 params.set("tab",tab);
 return path+"?"+params.toString()+hash;
}
export function isInternalPath(path:unknown):path is string {
 return typeof path==="string" && path.startsWith("/") && !path.startsWith("//") && !path.includes("\\") && !/[\u0000-\u001f]/.test(path);
}
function portal(path:string):string {
 const p=path.split(/[?#]/)[0];
 if(p==="/parent"||p.startsWith("/parent/"))return "parent";
 if(p==="/platform-owner"||p.startsWith("/platform-owner/"))return "owner";
 if(p==="/"||/^\/(login|post-login|forgot-password|reset-password|accept-invite|accept-guardian-invite|school-registration)(\/|$)/.test(p))return "public";
 return "staff";
}
export function canReturnTo(previous:unknown,current:string):boolean{
 return isInternalPath(previous)&&previous!==current&&portal(previous)===portal(current)&&portal(current)!=="public";
}
export function previousPath(state:unknown):unknown{return asState(state)[PREVIOUS_KEY];}
export function navigationPushState(state:unknown,previous:string,next:string):State{
 return previous===next?asState(state):{...asState(state),[OVERLAY_KEY]:[],[PREVIOUS_KEY]:previous};
}
/** Preserve normal browser/router semantics; only annotate in-app push entries. */
export function installNavigationHistory(win:Window){
 const h=win.history;
 const original=h.pushState.bind(h);
 h.pushState=(data:unknown,unused:string,url?:string|URL|null)=>{
  const current=win.location.pathname+win.location.search+win.location.hash;
  const target=new URL(url==null?win.location.href:String(url),win.location.href);
  const next=target.pathname+target.search+target.hash;
  return original(target.origin===win.location.origin?navigationPushState(data,current,next):data,unused,url);
 };
}
