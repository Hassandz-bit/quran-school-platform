export type NotificationSnapshotRow={notificationId:string;createdAt:string;readAt:string|null};
export type NotificationSnapshot={latest:number;ids:readonly string[]};
export function staffNotificationContext(roles:readonly string[],isSchoolAdmin:boolean):"staff"|"teacher" {
 return roles.includes("teacher")&&!isSchoolAdmin&&!roles.includes("academic_supervisor")&&!roles.includes("branch_manager")?"teacher":"staff";
}
export function notificationSnapshot(previous:NotificationSnapshot|null,rows:readonly NotificationSnapshotRow[]){
 const valid=rows.map(r=>({...r,time:Date.parse(r.createdAt)})).filter(r=>r.notificationId&&Number.isFinite(r.time));
 const latest=Math.max(previous?.latest??0,...valid.map(r=>r.time));
 const ids=new Set(previous?.latest===latest?previous.ids:[]);
 for(const r of valid)if(r.time===latest)ids.add(r.notificationId);
 const fresh=previous!==null&&valid.some(r=>!r.readAt&&(r.time>previous.latest||(r.time===previous.latest&&!previous.ids.includes(r.notificationId))));
 return {snapshot:{latest,ids:[...ids]},fresh};
}
