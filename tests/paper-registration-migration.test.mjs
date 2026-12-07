import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const sql=readFileSync(new URL("../supabase/112_paper_student_idempotency.sql",import.meta.url),"utf8");
test("paper enrollment adds only a nullable token to existing students",()=>{
 assert.match(sql,/add column if not exists paper_submission_id uuid/i);
 assert.match(sql,/where paper_submission_id is not null/i);
 assert.doesNotMatch(sql,/drop table|drop column|delete from public\.students/i);
});
test("tenant identity and token uniqueness are enforced even for two concurrent scans",()=>{
 assert.match(sql,/students_school_paper_submission_unique/);
 assert.match(sql,/students_school_paper_identity_unique/);
 assert.match(sql,/school_id, pg_catalog\.lower\(pg_catalog\.btrim\(first_name\)\)/);
 assert.match(sql,/pg_advisory_xact_lock/);
});
test("database registration is invoker security with branch-specific authorization",()=>{
 assert.match(sql,/security invoker set search_path = ''/);
 assert.match(sql,/auth\.uid\(\)/);
 assert.match(sql,/has_branch_permission\(target_school_id, target_branch_id, 'students\.manage'\)/);
 assert.match(sql,/has_branch_permission\(target_school_id, target_branch_id, 'students\.view'\)/);
 assert.match(sql,/revoke all on function public\.register_paper_student.*from public, anon/i);
 assert.match(sql,/grant execute on function public\.register_paper_student.*to authenticated/i);
 assert.match(sql,/return v_existing\.id/);
 assert.match(sql,/raise exception 'paper_submission_conflict'/);
 assert.match(sql,/raise exception 'paper_student_duplicate'/);
});
test("the new code inserts via standard students table and existing triggers, not service role",()=>{
 assert.match(sql,/insert into public\.students/);
 assert.doesNotMatch(sql,/security definer|service_role|auth\.users|http_post|storage\.objects/i);
 assert.doesNotMatch(sql,/grant update \(paper_submission_id\)/i);
 const helper=readFileSync(new URL("../client/src/lib/smart-paper-registration.ts",import.meta.url),"utf8");
 assert.match(helper,/client\.rpc\("register_paper_student"/);
 assert.doesNotMatch(helper,/from\("students"\)\.insert\(/);
});
