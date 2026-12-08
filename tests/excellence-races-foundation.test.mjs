import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { getAppNavigation } from "../client/src/lib/app-navigation.ts";

const sql=readFileSync(new URL("../docs/work-handoff/excellence-races-foundation.draft.sql",import.meta.url),"utf8");
const page=readFileSync(new URL("../client/src/pages/ExcellenceRaces.tsx",import.meta.url),"utf8");
const detail=readFileSync(new URL("../client/src/components/ExcellenceRaceDetail.tsx",import.meta.url),"utf8");
const has=(isSchoolAdmin,activeRoleCodes,enableExcellence)=>getAppNavigation({isSchoolAdmin,activeRoleCodes,enableExcellence}).some(i=>i.id==="excellence");

test("excellence navigation is web-opt-in and restricted to teachers and school administration",()=>{
 assert.equal(has(true,[],true),true);
 assert.equal(has(false,["teacher"],true),true);
 assert.equal(has(false,["guardian"],true),false);
 assert.equal(has(false,["student"],true),false);
 assert.equal(has(true,[],false),false);
 assert.equal(has(false,["teacher"],false),false);
});

test("review SQL scopes competition creation and checks subscription",()=>{
 assert.match(sql,/not v_admin and \(target_scope<>'class' or not excellence_private\.owns_class/);
 assert.match(sql,/private\.school_subscription_can_operate\(target_school_id\)/);
 assert.match(sql,/rollback;\s*$/);
});
test("review SQL snapshots participants and preserves tied ranks and certificate uniqueness",()=>{
 assert.match(sql,/primary key\(race_id,student_id\)/);
 assert.match(sql,/unique\(race_id,student_id,award_kind\)/);
 assert.match(sql,/rank\(\) over\(order by score desc\)/);
 assert.match(sql,/EXCELLENCE_INCOMPLETE_SCORES/);
});
test("score suggestion uses distinct target verses and does not score incomplete coverage",()=>{
 assert.match(sql,/generate_series\(r\.target_ayah_start::integer,r\.target_ayah_end::integer\)/);
 assert.match(sql,/q\.school_id=r\.school_id and q\.class_id=p\.class_id and q\.student_id=p\.student_id/);
 assert.match(sql,/case when observed=total then round/);
 assert.match(detail,/data\.quality!==null&&data\.completion!==null/);
 assert.match(page,/target_ayah_start:quranTarget/);
});
test("certificate notification uses active guardian relation and existing deduplicated writer",()=>{
 assert.match(sql,/sg\.student_id=c\.student_id and sg\.status='active'/);
 assert.match(sql,/public\.create_learning_follow_up_notification/);
 assert.match(sql,/'excellence_certificate',c\.id/);
 assert.match(detail,/notify_excellence_certificate/);
});

test("review SQL contains paired dollar-quoted function bodies",()=>{
 assert.doesNotMatch(sql,/\bas \$(?=\r?\n)|^\$;$/gm);
 assert.equal((sql.match(/\bas \$\$(?=\r?\n)/g)||[]).length,(sql.match(/^\$\$;$/gm)||[]).length);
});
