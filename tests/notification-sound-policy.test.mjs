import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {staffNotificationContext,notificationSnapshot} from "../client/src/lib/notification-sound-policy.ts";
const row=(notificationId,createdAt,readAt=null)=>({notificationId,createdAt,readAt});
const t1="2026-12-10T08:00:00Z",t2="2026-12-10T08:00:01Z";
test("notification context stays aligned with teacher and staff portals",()=>{
 assert.equal(staffNotificationContext(["teacher"],false),"teacher");
 assert.equal(staffNotificationContext(["teacher"],true),"staff");
 assert.equal(staffNotificationContext(["teacher","academic_supervisor"],false),"staff");
 assert.equal(staffNotificationContext(["teacher","branch_manager"],false),"staff");
 assert.equal(staffNotificationContext(["registrar"],false),"staff");
});
test("initial unread notifications are silent; new unread messages ring once",()=>{
 let s=notificationSnapshot(null,[row("old",t1)]);assert.equal(s.fresh,false);
 s=notificationSnapshot(s.snapshot,[row("new",t2),row("old",t1)]);assert.equal(s.fresh,true);
 s=notificationSnapshot(s.snapshot,[row("new",t2),row("old",t1)]);assert.equal(s.fresh,false);
 s=notificationSnapshot(s.snapshot,[row("new",t2,t2)]);assert.equal(s.fresh,false);
 s=notificationSnapshot(s.snapshot,[row("new",t2,t2),row("older",t1)]);assert.equal(s.fresh,false);
});
test("equal timestamp new notifications are heard, read messages and invalid dates are silent",()=>{
 let s=notificationSnapshot(null,[]);
 s=notificationSnapshot(s.snapshot,[row("a",t1,t1)]);assert.equal(s.fresh,false);
 s=notificationSnapshot(s.snapshot,[row("a",t1,t1),row("b",t1)]);assert.equal(s.fresh,true);
 s=notificationSnapshot(s.snapshot,[row("b",t1)]);assert.equal(s.fresh,false);
 s=notificationSnapshot(s.snapshot,[row("a",t1),row("bad","invalid")]);assert.equal(s.fresh,false);
});
test("all portal headers use shared controls and role-scoped refresh",()=>{
 const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
 const app=read("client/src/components/AppShell.tsx"),parent=read("client/src/components/ParentShell.tsx"),hook=read("client/src/hooks/usePortalNotifications.ts"),lib=read("client/src/lib/notifications.ts");
 assert.match(app,/usePortalNotifications\(user\?\.id,school\?\.id,staffNotificationContext/);
 assert.match(parent,/usePortalNotifications\(user\?\.id,undefined,"guardian",location\)/);
 assert.match(app,/PortalNotificationControls count=/);assert.match(parent,/PortalNotificationControls count=/);
 assert.match(hook,/fetchUnreadNotificationCount\(context\)/);
 assert.match(hook,/fetchMyNotifications\("inbox",null,context,30\)/);
 assert.match(hook,/if\(!live\)return/);
 assert.match(hook,/quranos:notifications-read/);assert.match(lib,/quranos:notifications-read/);
});
