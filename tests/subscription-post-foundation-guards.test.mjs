import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const sql=read("docs/work-handoff/subscription-post-foundation-guards.draft.sql");
const original=read("supabase/095_staff_schedules_leave_auto_absence.sql");
const target=["employee_work_schedules","learning_follow_up_targets","school_term_averages","school_track_result_history","school_track_results","staff_attendance_history","staff_attendance_records","staff_closure_days","staff_leave_periods"];
test("review draft covers exactly the nine identified tenant relations, not renewal or idempotency tables",()=>{
 const selected=sql.match(/foreach relation_name in array array\[([\s\S]*?)\] loop/)[1];
 assert.deepEqual([...selected.matchAll(/'([^']+)'/g)].map(x=>x[1]),target);
 assert.match(sql,/before insert or update or delete on public\.%I for each row execute function private\.enforce_school_subscription_write/);
 assert.match(sql,/SUBSCRIPTION_COVERAGE_EXPECTED_TABLE_MISSING/);
 assert.match(sql,/SUBSCRIPTION_COVERAGE_UNEXPECTED_GUARD/);
 assert.match(sql,/rollback;\s*$/);
});
test("worker logic remains identical except the two subscription filters; no cron rescheduling",()=>{
 const pick=s=>s.match(/create or replace function public\.generate_due_staff_absences\(\)[\s\S]*?\n\$\$;/)[0];
 const patched=pick(sql);
 assert.match(patched,/where s\.active and coalesce\(private\.school_subscription_can_operate\(s\.school_id\),false\)/);
 assert.match(patched,/and coalesce\(private\.school_subscription_can_operate\(c\.school_id\),false\)/);
 assert.equal(patched.replace(" and coalesce(private.school_subscription_can_operate(s.school_id),false)","").replace("\n      and coalesce(private.school_subscription_can_operate(c.school_id),false)",""),pick(original));
 assert.doesNotMatch(sql,/cron\.(schedule|unschedule)/);
 assert.match(sql,/revoke all on function public\.generate_due_staff_absences\(\) from public,anon,authenticated/);
});
test("payroll management keeps permission checks and leaves reads untouched",()=>{
 assert.match(sql,/select coalesce\(private\.school_subscription_can_operate\(target_school_id\),false\)\s+and case/);
 assert.match(sql,/public\.has_school_permission\(target_school_id,'finance\.manage'\)/);
 assert.match(sql,/public\.has_branch_permission\(target_school_id,target_branch_id,'finance\.manage'\)/);
 assert.doesNotMatch(sql,/create or replace function public\.payroll_can_view_scope/);
});
