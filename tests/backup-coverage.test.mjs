import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {SCHOOL_BACKUP_TABLES} from "../supabase/functions/create-school-backup/package.ts";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const inventory=JSON.parse(read("docs/backup-coverage-2026-12-10.json"));
test("dated v1 coverage explicitly classifies every observed omission",()=>{
 const omitted=[...inventory.candidatesForV2,...inventory.separateReview,...inventory.excludedAdministrativeOrSensitive];
 assert.equal(SCHOOL_BACKUP_TABLES.length,inventory.included);
 assert.equal(new Set(omitted).size,25);
 assert.equal(SCHOOL_BACKUP_TABLES.length+omitted.length,inventory.schoolScopedRelations);
 for(const name of omitted)assert.ok(!SCHOOL_BACKUP_TABLES.includes(name),name+" requires review of dated inventory");
});
test("backup page discloses scope and file sensitivity before download",()=>{
 const page=read("client/src/pages/SchoolBackups.tsx");
 for(const key of ["backup.partialTitle","backup.partialScope","backup.sensitiveFile","backup.checkNotRestore"]) {
  assert.ok(page.indexOf(key)>-1&&page.indexOf(key)<page.indexOf("onClick={createBackup}"));
  assert.equal(read("client/src/lib/locale.ts").split('"'+key+'"').length-1,2);
 }
});
