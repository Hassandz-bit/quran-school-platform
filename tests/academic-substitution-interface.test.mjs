import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const sql=read("docs/work-handoff/academic-substitution-foundation.draft.sql");
const page=read("client/src/pages/AcademicSubstitutions.tsx");
const hook=read("client/src/hooks/useRegularAcademicWriteAccess.ts");
test("substitution remains a review draft, not an activated migration",()=>{
 assert.match(sql,/rollback;\s*$/);
 assert.match(sql,/academic_private\.paper_import_context/);
 assert.match(sql,/ctx\.backend_pid=pg_backend_pid\(\) and ctx\.transaction_id=txid_current\(\)/);
 assert.match(sql,/academic_private\.delegated_write_audit/);
 assert.match(sql,/revoke all on function academic_private\.commit_paper_followup_sheet/);
});
test("substitute UI uses scoped server APIs and is online only",()=>{
 assert.match(page,/getMySubstitutionRoster\(grant\.id\)/);
 assert.match(page,/operationForPayload\(attOp\.current,rows\)/);
 assert.match(page,/operationForPayload\(qOp\.current,q\)/);
 assert.match(page,/!navigator\.onLine/);
 assert.match(page,/g\.active/);
 assert.match(read("client/src/App.tsx"),/isPaperWebAvailable\(\).*AcademicSubstitutions key=/);
});
test("ordinary entry checks date-specific own-teacher rights; offline never grants an administrator access",()=>{
 assert.match(hook,/get_my_regular_academic_write_access/);
 assert.match(hook,/target_session_date:date/);
 assert.match(hook,/!navigator\.onLine&&transient&&offlineAllowed\(\)/);
 assert.match(hook,/decisions\.current\.set\(decisionKey,false\)/);
 for(const path of ["client/src/pages/Attendance.tsx","client/src/pages/Memorization.tsx"]){
 const src=read(path);assert.match(src,/useRegularAcademicWriteAccess/);assert.match(src,/isRegularTeacherOfflineEligible\(isSchoolAdmin,activeRoleCodes\)/);
 }
});
