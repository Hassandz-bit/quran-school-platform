import assert from "node:assert/strict";
import test from "node:test";
import { SCHOOL_BACKUP_TABLES } from "../supabase/functions/create-school-backup/package.ts";
import { validateSchoolBackupPackage } from "../supabase/functions/validate-school-backup/logic.ts";
const school="10000000-0000-4000-8000-000000000001";
function fixture(){
 const tables=Object.fromEntries(SCHOOL_BACKUP_TABLES.map(t=>[t,[]]));
 tables.teachers=[{id:"t",school_id:school,profile_id:"p"}];
 tables.role_permissions=[{id:"r",school_id:school,permission_id:"permission"}];
 tables.document_records=[{id:"d",school_id:school,object_path:"school/doc.pdf"}];
 return {format:"quranos-school-backup",formatVersion:1,snapshotId:"40000000-0000-4000-8000-000000000004",generatedAt:"2026-12-11T00:00:00Z",school:{id:school},tables,profiles:[{id:"p"}],permissionCatalog:[{id:"permission"}],storage:{documentsIncluded:false,documentObjectPaths:["school/doc.pdf"]}};
}
const errors=p=>validateSchoolBackupPackage(p,school).errors;
test("valid structural fixture and missing linked references",()=>{
 assert.deepEqual(errors(fixture()),[]);
 const p=fixture();p.profiles=[];p.permissionCatalog=[];
 assert.ok(errors(p).includes("missing_profile"));assert.ok(errors(p).includes("missing_permission"));
});
test("duplicate linked references and row keys are rejected",()=>{
 const p=fixture();p.profiles.push(p.profiles[0]);p.permissionCatalog.push(p.permissionCatalog[0]);p.tables.teachers.push(p.tables.teachers[0]);
 for(const code of ["duplicate_profile","duplicate_permission","duplicate_primary_key:teachers"])assert.ok(errors(p).includes(code));
});
test("missing primary key and inconsistent document manifest are rejected",()=>{
 const p=fixture();delete p.tables.teachers[0].id;p.storage.documentObjectPaths=["different.pdf"];
 assert.ok(errors(p).includes("invalid_primary_key:teachers"));assert.ok(errors(p).includes("document_manifest_mismatch"));
});

test("core reference preflight rejects missing student and wrong-branch class",()=>{
 const p=fixture();
 p.tables.branches=[{id:"b1",school_id:school},{id:"b2",school_id:school}];
 p.tables.classes=[{id:"c1",school_id:school,branch_id:"b1"}];
 p.tables.students=[{id:"s1",school_id:school,branch_id:"b2",class_id:"c1"}];
 p.tables.attendance_records=[{id:"a1",school_id:school,student_id:"missing"}];
 const e=errors(p);
 assert.ok(e.includes("missing_or_mismatched_reference:students:school_id,branch_id,class_id"));
 assert.ok(e.includes("missing_or_mismatched_reference:attendance_records:student_id"));
 p.tables.students[0].branch_id="b1";
 p.tables.attendance_records[0].student_id="s1";
 assert.deepEqual(errors(p),[]);
});
