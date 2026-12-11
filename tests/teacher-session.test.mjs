import assert from "node:assert/strict";
import test from "node:test";
import { sessionHref, sessionDateFromSearch, selectSessionClass } from "../client/src/lib/teacher-session.ts";
const classes=[{id:"a",branchId:"b",canManage:true},{id:"c",branchId:"b",canManage:true},{id:"d",branchId:"b",canManage:false}];
test("links carry exact class and date through module transitions",()=>{
  const url=sessionHref("/memorization/revision","b","c","2026-12-10");
  const search=url.slice(url.indexOf("?"));
  assert.equal(selectSessionClass(classes,search),classes[1]);
  assert.equal(sessionDateFromSearch(search,"2026-12-11"),"2026-12-10");
});
test("rejects unknown or read-only class rather than selecting another",()=>{
  assert.equal(selectSessionClass(classes,"?session=1&branchId=b&classId=d"),undefined);
  assert.equal(selectSessionClass(classes,"?session=1&branchId=other&classId=c"),undefined);
  assert.equal(selectSessionClass(classes,"?session=1&branchId=b&classId=x"),undefined);
  assert.equal(selectSessionClass(classes,""),classes[0]);
});
test("rejects invalid calendar dates and preserves valid leap day",()=>{
  assert.equal(sessionDateFromSearch("?date=2026-02-30","fallback"),"fallback");
  assert.equal(sessionDateFromSearch("?date=2024-02-29","fallback"),"2024-02-29");
  assert.equal(sessionDateFromSearch("?date=tomorrow","fallback"),"fallback");
});
