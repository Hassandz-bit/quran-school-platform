import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
const page=readFileSync(new URL("../client/src/pages/Dashboard.tsx",import.meta.url),"utf8");
test("dashboard actions are grouped and remain reachable when summary loading fails",()=>{
 assert.match(page,/quickActions\.filter\(action => action\.group === group\.id\)/);
 assert.doesNotMatch(page,/\]\.slice\(0, 4\)/);
 assert.ok(page.indexOf("{quickActions.length > 0") < page.indexOf("{isLoading ?"));
 assert.match(page,/canManageSchool \? \[[\s\S]*?path:"\/backups"/);
});
test("school identity remounts dashboard data and class details retain the selected identifier",()=>{
 assert.match(page,/key=\{JSON\.stringify\(\[user\?\.id,school\?\.id\]\)\}/);
 assert.match(page,/canManageSchool && <Button[\s\S]*?encodeURIComponent\(classItem\.id\)/);
});
