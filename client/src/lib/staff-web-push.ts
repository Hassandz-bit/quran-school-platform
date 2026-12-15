import {getSupabaseClient} from "./supabase";
import {isNativeAndroid} from "./native-app";

export type StaffPushContext="staff"|"teacher";
export type StaffPushStatus="unsupported"|"denied"|"unconfigured"|"available"|"enabled";
type Device={publicKey?:string|null;contexts:("staff"|"teacher"|"guardian")[];sound:boolean};
export type StaffPushState={status:StaffPushStatus;sound:boolean};
function supported(){return typeof window!=="undefined"&&!isNativeAndroid()&&"serviceWorker" in navigator&&"PushManager" in window&&"Notification" in window;}
function vapidBytes(key:unknown):ArrayBuffer|undefined{
 if(typeof key!=="string"||! /^[A-Za-z0-9_-]{87}$/.test(key))return;
 try{const s=atob(key.replace(/-/g,"+").replace(/_/g,"/")+"=");const b=new Uint8Array(s.length);for(let i=0;i<s.length;i++)b[i]=s.charCodeAt(i);return b.length===65&&b[0]===4?b.buffer:undefined;}catch{return;}
}
function matches(sub:PushSubscription,key:ArrayBuffer){const actual=sub.options.applicationServerKey;if(!actual)return false;const a=new Uint8Array(actual),b=new Uint8Array(key);return a.length===b.length&&a.every((v,i)=>v===b[i]);}
async function readyRegistration(){
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{return await Promise.race([navigator.serviceWorker.ready,new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error("push_worker_unavailable")),8000);})]);}
 finally{if(timer)clearTimeout(timer);}
}
async function device(endpoint?:string):Promise<Device>{
 const {data,error}=await getSupabaseClient().rpc("get_my_portal_push_device",{target_endpoint:endpoint??null});
 if(error||!data)throw error??Error("push_unavailable");
 const x=data as Device;
 if(!Array.isArray(x.contexts)||typeof x.sound!=="boolean")throw Error("push_unavailable");
 return x;
}
async function assertAccount(expected:string){
 const {data,error}=await getSupabaseClient().auth.getUser();
 if(error||data.user?.id!==expected)throw Error("push_account_changed");
}
export async function getStaffWebPushState(context:StaffPushContext):Promise<StaffPushState>{
 if(!supported())return {status:"unsupported",sound:true};
 if(Notification.permission==="denied")return {status:"denied",sound:true};
 const config=await device();
 const key=vapidBytes(config.publicKey);
 if(!key)return {status:"unconfigured",sound:true};
 const reg=await readyRegistration(),sub=await reg.pushManager.getSubscription();
 if(!sub||!matches(sub,key))return {status:"available",sound:true};
 const state=await device(sub.endpoint);
 return {status:state.contexts.includes(context)?"enabled":"available",sound:state.sound};
}
export async function enableStaffWebPush(context:StaffPushContext,expectedUser:string):Promise<StaffPushState>{
 if(!supported())return {status:"unsupported",sound:true};
 const permission=Notification.permission==="default"?await Notification.requestPermission():Notification.permission;
 if(permission!=="granted")return {status:"denied",sound:true};
 await assertAccount(expectedUser);
 const config=await device(),key=vapidBytes(config.publicKey);
 if(!key)return {status:"unconfigured",sound:true};
 const reg=await readyRegistration();let sub=await reg.pushManager.getSubscription();
 // Never silently replace another portal's subscription or a different VAPID key.
 if(sub&&!matches(sub,key))throw Error("push_key_mismatch");
 if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
 const j=sub.toJSON(),p256dh=j.keys?.p256dh,authKey=j.keys?.auth;
 if(!j.endpoint||!p256dh||!authKey)throw Error("push_subscription_incomplete");
 await assertAccount(expectedUser);
 const {data,error}=await getSupabaseClient().rpc("register_my_portal_push_subscription",{target_context:context,target_endpoint:j.endpoint,target_p256dh:p256dh,target_auth_key:authKey,target_user_agent:navigator.userAgent.slice(0,120)});
 if(error||data!==true)throw error??Error("push_registration_failed");
 return getStaffWebPushState(context);
}
export async function disableStaffWebPush(context:StaffPushContext,expectedUser:string):Promise<StaffPushState>{
 if(!supported())return {status:"unsupported",sound:true};
 const reg=await readyRegistration(),sub=await reg.pushManager.getSubscription();
 if(!sub)return {status:Notification.permission==="denied"?"denied":"available",sound:true};
 await assertAccount(expectedUser);
 const {data,error}=await getSupabaseClient().rpc("remove_my_portal_push_context",{target_context:context,target_endpoint:sub.endpoint});
 if(error)throw error;
 // Only unsubscribe if the server removed the final context on our own endpoint.
 if(data===true)await sub.unsubscribe();
 return getStaffWebPushState(context);
}
export async function saveStaffWebPushSound(context:StaffPushContext,expectedUser:string,sound:boolean){
 const reg=await readyRegistration(),sub=await reg.pushManager.getSubscription();
 if(!sub)throw Error("push_subscription_missing");
 await assertAccount(expectedUser);
 const {data,error}=await getSupabaseClient().rpc("save_my_portal_push_sound",{target_context:context,target_endpoint:sub.endpoint,target_sound:sound});
 if(error||data!==true)throw error??Error("push_sound_failed");
}
export async function testStaffWebPush(sound:boolean){
 if(!supported()||Notification.permission!=="granted")throw Error("push_permission_required");
 const reg=await readyRegistration();
 await reg.showNotification("QuranOS",{body:"Notification test",icon:"/pwa-icon-192.svg?v=3d-2",tag:"quranos-staff-test",silent:!sound,data:{url:"/notifications"}});
}
