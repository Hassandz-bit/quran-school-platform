import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {getAppNavigation} from "../client/src/lib/app-navigation.ts";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
test("teacher navigation separates each session and group without exposing administration",()=>{
 const nav=getAppNavigation({isSchoolAdmin:false,activeRoleCodes:["teacher"]});
 for(const section of ["hifz","recitation","revision","assessment","group"])assert.ok(nav.some(n=>n.path==="/memorization/"+section));
 assert.ok(!nav.some(n=>n.id==="classes"||n.id==="students"));
 const app=read("client/src/App.tsx");
 for(const section of ["hifz","recitation","revision","assessment","group"])assert.ok(app.includes('path="/memorization/'+section+'"'));
});
test("category migration preserves class IDs and tenant scope, restricts writes and guards subscription",()=>{
 const sql=read("supabase/110_class_categories_hierarchy.sql");
 assert.match(sql,/foreign key \(school_id,branch_id,category_id\)/i);
 assert.match(sql,/references public\.class_categories\(school_id,branch_id,id\)/i);
 assert.match(sql,/enable row level security/i);
 assert.match(sql,/grant update \(name\) on public\.class_categories/i);
 assert.match(sql,/classes\.manage/);
 assert.match(sql,/private\.enforce_school_subscription_write/);
 assert.doesNotMatch(sql,/delete from public\.(classes|students)|drop table/i);
});
test("learning hierarchy metadata augments already-scoped classes and never changes authorization",()=>{
 const lib=read("client/src/lib/class-hierarchy.ts");
 const mem=read("client/src/lib/memorization.ts");
 const att=read("client/src/lib/attendance.ts");
 assert.match(lib,/\.eq\("school_id",schoolId\)\.in\("id",classIds\)/);
 assert.match(mem,/fetchClassHierarchy\(client, schoolId, allowedClassIds\)/);
 assert.match(att,/fetchClassHierarchy\(client, schoolId, \(\(classDetailsResult\.data/);
 assert.match(mem,/canManage: classAccess\.get\(row\.id\)\?\.manage === true/);
 assert.match(att,/canManage: classAccess\.get\(row\.id\)\?\.manage === true/);
});
