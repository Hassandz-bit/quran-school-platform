import test from "node:test";
import assert from "node:assert/strict";
import {changedSubstituteAttendanceRows,validSubstitutePortion} from "../client/src/lib/substitution-drafts.ts";
test("unchanged attendance never overwrites an existing record",()=>{
 const students=[{id:"a",attendance:{status:"late",note:"Existing",arrivalTime:"18:05:00",updatedAt:"v1"}},{id:"b",attendance:null},{id:"c",attendance:{status:"present",note:null,arrivalTime:"18:00:00",updatedAt:"v2"}}];
 const drafts={a:{status:"late",note:" Existing ",arrivalTime:"18:05"},b:{status:"present",note:"",arrivalTime:""},c:{status:"present",note:"",arrivalTime:"18:00:00"},foreign:{status:"absent",note:"",arrivalTime:""}};
 assert.deepEqual(changedSubstituteAttendanceRows(students,drafts),[{student_id:"b",status:"present",arrival_time:null,note:null,expected_updated_at:null}]);
 drafts.a.status="absent";
 assert.deepEqual(changedSubstituteAttendanceRows(students,drafts)[0],{student_id:"a",status:"absent",arrival_time:null,note:"Existing",expected_updated_at:"v1"});
});
test("portion requires whole valid ayah numbers in the selected surah",()=>{
 assert.ok(validSubstitutePortion(1,4,4));
 for(const pair of [[0,4],[1,5],[2,1],[1.5,3],[NaN,3]])assert.equal(validSubstitutePortion(...pair,4),false);
});
