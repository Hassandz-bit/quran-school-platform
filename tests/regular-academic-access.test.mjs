import assert from "node:assert/strict";
import test from "node:test";
import {isRegularTeacherOfflineEligible,allowOfflineCapture} from "../client/src/lib/regular-academic-access.ts";
test("offline capture is restricted to regular teacher roles",()=>{
 for(const roles of [undefined,[],["guardian"],["school_admin"],["teacher","branch_manager"],["teacher","school_admin"]])assert.equal(isRegularTeacherOfflineEligible(false,roles),false);
 assert.equal(isRegularTeacherOfflineEligible(true,["teacher"]),false);
 assert.equal(isRegularTeacherOfflineEligible(false,["teacher"]),true);
 assert.equal(isRegularTeacherOfflineEligible(false,["teacher","guardian"]),true);
});
test("explicit server denial never becomes offline authority",()=>{
 assert.equal(allowOfflineCapture(true,false),false);
 assert.equal(allowOfflineCapture(false,true),false);
 assert.equal(allowOfflineCapture(true,true),true);
 assert.equal(allowOfflineCapture(true,null),true);
});
