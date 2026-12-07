import assert from "node:assert/strict";
import test from "node:test";
import {getAppNavigation} from "../client/src/lib/app-navigation.ts";
import {getParentWindowLabel,getStaffPortalHeading,parentSectionLabels} from "../client/src/lib/portal-heading.ts";
test("teacher heading follows every dedicated route in both languages",()=>{
 for(const locale of ["ar","en"]){
  const roles=["teacher"],nav=getAppNavigation({isSchoolAdmin:false,activeRoleCodes:roles,locale});
  for(const item of nav){
   assert.deepEqual(getStaffPortalHeading(item.path,nav,roles,false,locale),{portal:locale==="ar"?"بوابة المعلم":"Teacher Portal",window:item.label});
  }
  assert.equal(getStaffPortalHeading("/memorization/revision/nested",nav,roles,false,locale).window,locale==="ar"?"المراجعة":"Revision");
 }
});
test("manager and admin roles are not incorrectly titled teacher",()=>{
 for(const roles of [["teacher","branch_manager"],["teacher","academic_supervisor"],["teacher","school_admin"]]){
  const admin=roles.includes("school_admin");
  const nav=getAppNavigation({isSchoolAdmin:admin,activeRoleCodes:roles});
  assert.deepEqual(getStaffPortalHeading("/attendance",nav,roles,admin,"ar"),{portal:undefined,window:"الحضور"});
 }
});
test("parent heading tracks all sections, home and notifications rather than stale tab",()=>{
 for(const [id,labels] of Object.entries(parentSectionLabels)){
  assert.equal(getParentWindowLabel("/parent/students/student-a",id,"ar"),labels[0]);
  assert.equal(getParentWindowLabel("/parent/students/student-a",id,"en"),labels[1]);
  assert.equal(getParentWindowLabel("/parent",id,"ar"),"أبنائي");
  assert.equal(getParentWindowLabel("/parent/notifications",id,"en"),"Notifications");
 }
});
