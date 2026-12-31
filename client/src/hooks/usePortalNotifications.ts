import {useEffect,useRef,useState} from "react";
import {fetchMyNotifications,fetchUnreadNotificationCount,type NotificationContext} from "@/lib/notifications";
import {notificationSnapshot,type NotificationSnapshot} from "@/lib/notification-sound-policy";
import {isNativeAndroid} from "@/lib/native-app";

let audio:AudioContext|undefined;
function getAudio(){
 if(!audio||audio.state==="closed"){
  const C=window.AudioContext||(window as unknown as {webkitAudioContext?:typeof AudioContext}).webkitAudioContext;
  if(!C)return;
  audio=new C();
 }
 return audio;
}
function playChime(ctx:AudioContext){
 if(ctx.state!=="running")return;
 const start=ctx.currentTime;
 for(const [index,hz] of [660,880].entries()){
  const oscillator=ctx.createOscillator(),gain=ctx.createGain(),at=start+index*.14;
  oscillator.type="sine";oscillator.frequency.value=hz;
  gain.gain.setValueAtTime(.001,at);gain.gain.exponentialRampToValueAtTime(.12,at+.025);gain.gain.exponentialRampToValueAtTime(.001,at+.18);
  oscillator.connect(gain);gain.connect(ctx.destination);oscillator.start(at);oscillator.stop(at+.2);
 }
}
function preference(key:string){try{return localStorage.getItem(key)==="on";}catch{return false;}}
const READ_EVENT="quranos:notifications-read";
export function usePortalNotifications(userId:string|undefined,schoolId:string|undefined,context:NotificationContext,location:string){
 const scope=JSON.stringify([userId??"",schoolId??"",context]);
 const key="quranos:notification-sound:"+scope;
 const [badge,setBadge]=useState<{scope:string;count:number}|null>(null);
 const [sound,setSound]=useState<{scope:string;enabled:boolean}|null>(null);
 const enabled=sound?.scope===scope&&sound.enabled;
 const enabledRef=useRef(false);enabledRef.current=enabled;
 const refreshRef=useRef<()=>void>(()=>{});
 const web=typeof window!=="undefined"&&!isNativeAndroid();
 useEffect(()=>{setSound({scope,enabled:web&&preference(key)});},[key,scope,web]);
 useEffect(()=>{
  if(!web||!enabled)return;
  const unlock=()=>{try{const ctx=getAudio();if(ctx?.state==="suspended")void ctx.resume().catch(()=>{});}catch{/* unsupported */}};
  window.addEventListener("pointerdown",unlock);
  window.addEventListener("keydown",unlock);
  return()=>{window.removeEventListener("pointerdown",unlock);window.removeEventListener("keydown",unlock);};
 },[web,enabled]);
 const toggleSound=()=>{
  if(!web||!userId)return;
  const next=!enabled;
  enabledRef.current=next;
  setSound({scope,enabled:next});
  try{localStorage.setItem(key,next?"on":"off");}catch{/* optional */}
  if(next){try{const ctx=getAudio();if(ctx)void ctx.resume().then(()=>{if(enabledRef.current)playChime(ctx);}).catch(()=>{});}catch{/* unsupported */}}
 };
 useEffect(()=>{
  let live=true,running=false;let previous:NotificationSnapshot|null=null;
  if(!userId){refreshRef.current=()=>{};return;}
  const refresh=async()=>{
   if(!live||running||!navigator.onLine||document.visibilityState!=="visible")return;
   running=true;
   try{
    const count=await fetchUnreadNotificationCount(context);
    if(!live)return;
    setBadge({scope,count});
    // Badge polling stays active even when sound is off.
    if(!web||!enabled)return;
    if(count===0){
     // An empty baseline lets the first subsequent unread item ring.
     previous??=notificationSnapshot(null,[]).snapshot;
     return;
    }
    const rows=await fetchMyNotifications("inbox",null,context,30);
    if(!live)return;
    const next=notificationSnapshot(previous,rows);
    previous=next.snapshot;
    if(next.fresh&&enabledRef.current&&document.visibilityState==="visible"&&document.hasFocus()&&audio?.state==="running")playChime(audio);
   }catch{/* Keep last successful badge and snapshot on network failure. */}
   finally{running=false;}
  };
  const trigger=()=>void refresh();
  refreshRef.current=trigger;trigger();
  const timer=window.setInterval(trigger,15000);
  window.addEventListener("focus",trigger);window.addEventListener("online",trigger);window.addEventListener(READ_EVENT,trigger);
  document.addEventListener("visibilitychange",trigger);
  return()=>{live=false;refreshRef.current=()=>{};window.clearInterval(timer);window.removeEventListener("focus",trigger);window.removeEventListener("online",trigger);window.removeEventListener(READ_EVENT,trigger);document.removeEventListener("visibilitychange",trigger);};
 },[scope,userId,context,web,enabled]);
 useEffect(()=>{refreshRef.current();},[location]);
 return {unreadCount:badge?.scope===scope?badge.count:0,soundEnabled:!!enabled,toggleSound,soundAvailable:web};
}
