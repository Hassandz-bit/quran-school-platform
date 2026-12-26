import test from "node:test";
import assert from "node:assert/strict";
import {buildStaffBatchRows,canSaveStaffBatchRow,hasStaffBatchRecord,staffBatchUnits} from "../client/src/lib/staff-attendance-batch.ts";
const day="2026-12-26";
const employee={payeeKind:"employee",employeeId:"e",teacherId:null,branchId:"b",fullName:"Employee",jobLabel:"Guard",payUnit:"day",expectedUnitsPerWeek:5};
const teacher={payeeKind:"teacher",teacherId:"t",employeeId:null,branchId:"b",fullName:"Teacher",jobLabel:"Teacher",payUnit:"session",expectedUnitsPerWeek:4};
const schedule=(label,weekday=6)=>({teacher_id:"t",payee_kind:"teacher",schedule_label:label,weekday,start_time:"09:00",end_time:"10:00"});
const previous={id:"r",date:day,payeeKind:"teacher",teacherId:"t",employeeId:null,fullName:"Teacher",unitKind:"session",units:1,status:"present",sessionLabel:"A",note:null};
test("show every candidate and each scheduled session separately, without selecting attendance by default",()=>{
 const rows=buildStaffBatchRows([employee,teacher],[schedule("A"),schedule("B"),schedule("B"),schedule("C",1)],[previous],day);
 assert.equal(rows.length,3);assert.equal(rows[0].candidate.jobLabel,"Guard");assert.equal(rows[1].saved,true);assert.equal(rows[2].saved,false);
 assert.ok(rows.every(r=>r.status===""));assert.equal(rows[2].sessionLabel,"B");
});
test("preflight matches exact person, day and session and protects existing daily absence",()=>{
 const [row]=buildStaffBatchRows([teacher],[schedule("B")],[],day);
 assert.equal(hasStaffBatchRecord(row,[previous],day),false);
 assert.equal(hasStaffBatchRecord(row,[{...previous,sessionLabel:"B"}],day),true);
 assert.equal(hasStaffBatchRecord(row,[{...previous,unitKind:"day",status:"absent"}],day),true);
 assert.equal(hasStaffBatchRecord(row,[{...previous,date:"2026-12-25",sessionLabel:"B"}],day),false);
});
test("validate explicit statuses, missing labels and payable units",()=>{
 const [row]=buildStaffBatchRows([teacher],[],[],day);
 assert.equal(staffBatchUnits(row),null);assert.equal(staffBatchUnits({...row,status:"present"}),null);
 assert.equal(staffBatchUnits({...row,status:"absent",sessionLabel:"A",units:"77"}),0);
 assert.equal(staffBatchUnits({...row,status:"late",sessionLabel:"A",units:"0"}),null);
 assert.equal(staffBatchUnits({...row,status:"present",sessionLabel:"A",units:"1.5"}),1.5);
 const [hour]=buildStaffBatchRows([{...employee,payUnit:"hour"}],[],[],day);
 assert.equal(hour.units,"");assert.equal(staffBatchUnits({...hour,status:"present"}),null);
 assert.equal(staffBatchUnits({...hour,status:"present",units:"5"}),null);
 assert.equal(canSaveStaffBatchRow(hour),false);
});

test("only database-unique attendance keys are eligible for batch save",()=>{
 const rows=buildStaffBatchRows([employee,teacher,{...teacher,teacherId:"td",payUnit:"day"},{...employee,employeeId:"eh",payUnit:"hour"},{...employee,employeeId:"et",payUnit:"task"},{...employee,employeeId:"es",payUnit:"session"}],[schedule("A")],[],day);
 assert.deepEqual(rows.map(canSaveStaffBatchRow),[true,true,false,false,false,false]);
});
