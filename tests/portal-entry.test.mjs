import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {parseLoginPortal,verifiedPortalPath} from "../client/src/lib/portal-entry.ts";
const r=(path)=>({path,label:path});
test("explicit role entry never treats an unrelated role as a teacher",()=>{
 assert.equal(verifiedPortalPath("teacher",[r("/dashboard")],[],true),null);
 assert.equal(verifiedPortalPath("teacher",[r("/attendance")],["academic_supervisor"],false),null);
 assert.equal(verifiedPortalPath("teacher",[r("/attendance")],["branch_manager"],false),null);
 assert.equal(verifiedPortalPath("teacher",[r("/dashboard"),r("/attendance")],["teacher"],true),"/attendance");
});
test("guardian entry requires verified linked students",()=>{
 assert.equal(verifiedPortalPath("guardian",[r("/dashboard")],[],false),null);
 assert.equal(verifiedPortalPath("guardian",[],[],true),"/parent");
 assert.equal(verifiedPortalPath("admin",[r("/attendance")],["teacher"],true),null);
});
test("administration entry preserves legitimate staff routes",()=>{
 assert.equal(verifiedPortalPath("admin",[r("/dashboard"),r("/attendance")],["teacher"],false),"/dashboard");
 assert.equal(verifiedPortalPath("admin",[r("/finance")],["finance_officer"],false),"/finance");
 assert.equal(verifiedPortalPath("admin",[r("/members")],["registrar"],false),"/members");
 assert.equal(verifiedPortalPath("admin",[r("/attendance")],["academic_supervisor"],false),"/attendance");
 assert.equal(parseLoginPortal("unknown"),null);
 assert.equal(parseLoginPortal("teacher"),"teacher");
});
test("explicit portal verification failure does not enter fallback route",()=>{
 const src=readFileSync(new URL("../client/src/pages/PostLoginRedirect.tsx",import.meta.url),"utf8");
 assert.match(src,/verifiedPortalPath\(requestedPortal,availableRoutes,activeRoleCodes,students.length>0\)/);
 assert.match(src,/if\(requestedPortal\)\{rejectPortal\("verification"\);return;\}/);
 assert.match(src,/void signOut\(\)/);
 assert.match(src,/requestedPortal!=="admin"/);
});
