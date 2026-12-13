import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const sql=read("docs/work-handoff/safe-academic-entity-deletion.draft.sql");
const ui=read("client/src/components/SafeEntityDeleteButton.tsx");
test("deletion draft remains unactivated and rejects all foreign-key references",()=>{
 assert.match(sql,/c.contype='f' and c.confrelid=v_relation/);
 assert.match(sql,/for update of t/);
 assert.match(sql,/ENTITY_DELETE_HAS_DEPENDENCIES/);
 assert.match(sql,/rollback;\s*$/);
 assert.match(sql,/revoke delete,truncate on public.students,public.teachers,public.classes,public.branches/);
});
test("historical paper, imports and financial references block permanent deletion",()=>{
 for(const name of ["paper_followup_sheets","student_import_rows","guardian_import_rows","school_track_result_history","payroll_audit_events","treasury_audit_events","notification_campaigns","platform_audit_log"])assert.ok(sql.includes(name));
 assert.match(sql,/HISTORICAL_REFERENCES/);
 assert.match(sql,/share row exclusive mode/);
 assert.match(sql,/school_subscription_can_operate/);
});
test("UI requires dependency check, reason and exact successful result",()=>{
 assert.match(ui,/preview_academic_entity_deletion/);
 assert.match(ui,/preview.blockers.length!==0/);
 assert.match(ui,/!reason.trim\(\)/);
 assert.match(ui,/data!==true/);
 assert.match(ui,/!navigator\.onLine\|\|saving\.current\|\|busy/);
 assert.match(ui,/Capacitor.isNativePlatform\(\)/);
});

test("confirmation is isolated by authenticated actor, school and entity",()=>{
 assert.match(ui,/school\?\.id!==props\.schoolId/);
 assert.match(ui,/authorizationLoading\|\|authorizationError\|\|!user\?\.id/);
 assert.match(ui,/key=\{JSON\.stringify\(\[user\.id,props\.schoolId,props\.kind,props\.entityId\]\)\}/);
 assert.match(ui,/useEffect\(\(\)=>\(\)=>\{generation\.current\+\+;\},\[\]\)/);
});
