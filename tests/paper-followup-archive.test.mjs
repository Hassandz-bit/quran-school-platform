import test from "node:test";
import assert from "node:assert/strict";
import { paperArchivePath,validatePaperArchiveInfo,validateArchiveSource,archiveImageExtension,ARCHIVE_MAX_BYTES } from "../client/src/lib/paper-followup-archive-contract.ts";
const school="a1b2c3d4-0000-4000-8000-000000000001",sheet="a1b2c3d4-0000-4000-8000-000000000002",other="a1b2c3d4-0000-4000-8000-000000000003",digest="a".repeat(64);
const info={path:paperArchivePath(school,sheet,digest),digest,archived:false};
test("archive paths are bound to school, sheet and approved digest",()=>{
 assert.deepEqual(validatePaperArchiveInfo(info,school,sheet),info);
 assert.throws(()=>validatePaperArchiveInfo(info,other,sheet),/archive_info/);
 assert.throws(()=>validatePaperArchiveInfo(info,school,other),/archive_info/);
 assert.throws(()=>validatePaperArchiveInfo({...info,path:info.path+"/extra"},school,sheet),/archive_info/);
 assert.throws(()=>paperArchivePath(school,"../"+sheet,digest),/archive_info/);
 assert.throws(()=>validatePaperArchiveInfo(null,school,sheet),/archive_info/);
});
test("archive rejects a different source, oversize, empty or unsupported content",()=>{
 assert.doesNotThrow(()=>validateArchiveSource(info,digest,{type:"image/jpeg",size:100}));
 assert.throws(()=>validateArchiveSource(info,"b".repeat(64),{type:"image/jpeg",size:100}),/archive_source_mismatch/);
 for(const blob of [{type:"image/jpeg",size:0},{type:"image/jpeg",size:ARCHIVE_MAX_BYTES+1},{type:"text/html",size:100},{type:"image/svg+xml",size:100}])assert.throws(()=>validateArchiveSource(info,digest,blob),/archive_format/);
 assert.equal(archiveImageExtension("image/png"),"png");assert.equal(archiveImageExtension("constructor"),undefined);
});
