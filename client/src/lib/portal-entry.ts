import type {AuthenticatedRoute} from "./default-route.ts";
export type LoginPortal="admin"|"teacher"|"guardian";
export function parseLoginPortal(value:string|null):LoginPortal|null{
 return value==="admin"||value==="teacher"||value==="guardian"?value:null;
}
export function verifiedPortalPath(portal:LoginPortal,routes:readonly AuthenticatedRoute[],roles:readonly string[],guardian:boolean):string|null{
 if(portal==="guardian")return guardian?"/parent":null;
 if(portal==="teacher")return roles.includes("teacher")&&routes.some(r=>r.path==="/attendance")?"/attendance":null;
 // Administration also includes the existing finance, registrar and supervisory workspaces.
 return routes.find(r=>r.path==="/dashboard")?.path
  ??routes.find(r=>r.path==="/branches")?.path
  ??routes.find(r=>r.path==="/finance"||r.path==="/members")?.path
  ??(roles.some(r=>r==="academic_supervisor"||r==="branch_manager")&&routes.some(r=>r.path==="/attendance")?"/attendance":null);
}
