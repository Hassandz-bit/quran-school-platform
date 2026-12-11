import assert from "node:assert/strict";
import test from "node:test";
import { readSchoolPages } from "../supabase/functions/create-school-backup/completeness.ts";
const school = "10000000-0000-4000-8000-000000000001";
const row = i => ({ id: "20000000-0000-4000-8000-" + String(i).padStart(12,"0"), school_id: school });
const ok = (data,count) => ({ data,count,error:null });
test("exports 1251 rows despite a lower API response cap", async () => {
  const all = Array.from({length:1251},(_,i)=>row(i));
  let calls = 0;
  const result = await readSchoolPages("students", school, "id", async (after,limit) => {
    calls++;
    const remaining = all.filter(r=>after===null || r.id>after);
    return ok(remaining.slice(0, Math.min(limit,100)),remaining.length);
  });
  assert.deepEqual(result,all);
  assert.equal(calls,13);
});
test("rejects missing pages, changed counts, duplicate keys and cross-school rows", async () => {
  await assert.rejects(readSchoolPages("students",school,"id",async()=>ok([],1)),/backup_incomplete_rows/);
  await assert.rejects(readSchoolPages("students",school,"id",async after=>after?ok([row(2)],2):ok([row(1)],2)),/backup_incomplete_rows/);
  await assert.rejects(readSchoolPages("students",school,"id",async()=>ok([row(1),row(1)],2)),/backup_page_scope_or_order/);
  await assert.rejects(readSchoolPages("students",school,"id",async()=>ok([{...row(1),school_id:"other"}],1)),/backup_page_scope_or_order/);
});
test("handles empty tables and school-keyed receipt counters",async()=>{
  assert.deepEqual(await readSchoolPages("students",school,"id",async()=>ok([],0)),[]);
  assert.deepEqual(await readSchoolPages("official_receipt_counters",school,"school_id",async()=>ok([{school_id:school}],1)),[{school_id:school}]);
});
