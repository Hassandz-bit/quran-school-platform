import test from "node:test";
import assert from "node:assert/strict";
import { deriveHifzCatchup, deriveAbsenceTargetCandidates, readCatchupReference, writeCatchupReference, validCatchupAttempt, stripCatchupReference, subtractVerseRange, countCatchupDays } from "../client/src/lib/hifz-catchup.ts";
const row=(id,date,start,end,result="not_memorized",extra={})=>({id,studentId:"s",recordDate:date,createdAt:date+"T10:00:00Z",sessionType:"new_hifz",surahNumber:54,ayahStart:start,ayahEnd:end,rating:4,recitationResult:result,...extra});
test("partial coverage splits and retains original date",()=>{
 const items=deriveHifzCatchup([row("a","2026-12-01",1,10),row("b","2026-12-02",4,6,"memorized")],"2026-12-02");
 assert.deepEqual(items[0].remaining,[{start:1,end:3},{start:7,end:10}]);
 assert.equal(countCatchupDays(items),1);
});
test("successful range covers several dates, no cross-student or cross-surah coverage",()=>{
 const items=deriveHifzCatchup([row("a","2026-12-01",1,5),row("b","2026-12-02",6,10),row("c","2026-12-03",1,10,"memorized"),row("d","2026-12-01",1,5,"not_memorized",{studentId:"other"}),row("e","2026-12-01",1,5,"not_memorized",{surahNumber:55})],"2026-12-03");
 assert.deepEqual(items.map(i=>i.sourceId).sort(),["d","e"]);
});
test("ignore future, blank and unrelated records; failed attempt does not close",()=>{
 const items=deriveHifzCatchup([row("a","2026-12-01",1,5),row("b","2026-12-02",1,5,"memorized",{rating:1}),row("c","2026-12-03",1,5,"memorized"),row("d","2026-12-01",1,5,null),row("e","2026-12-01",1,5,"not_memorized",{sessionType:"near_revision"})],"2026-12-02");
 assert.equal(items.length,2);
 assert.equal(countCatchupDays(items),2);
});
test("invalid coverage does not remove ranges",()=>assert.deepEqual(subtractVerseRange([{start:1,end:5}],{start:3,end:2}),[{start:1,end:5}]));

const target=(extra={})=>({id:"t",studentId:"s",assignedOn:"2026-12-01",dueOn:"2026-12-03",status:"active",kind:"new_memorization",surahNumber:54,ayahStart:1,ayahEnd:10,...extra});
const absence=(extra={})=>({sessionId:"session",studentId:"s",date:"2026-12-03",status:"absent",...extra});
test("only an active documented target due on an actual absent day is suggested",()=>{
 const items=deriveAbsenceTargetCandidates([target(),target({id:"cancelled",status:"cancelled"}),target({id:"other",studentId:"other"}),target({id:"revision",kind:"revision"}),target({id:"wrongDate",dueOn:"2026-12-04"})],[absence()],[],"2026-12-05");
 assert.deepEqual(items.map(i=>[i.sourceId,i.attendanceSessionId,i.date]),[["t","session","2026-12-03"]]);
 assert.equal(deriveAbsenceTargetCandidates([target()],[absence({status:"present"})],[],"2026-12-05").length,0);
});
test("documented target retains only uncovered verses and excludes pre-assignment or future records",()=>{
 const records=[row("old","2026-11-30",1,10,"memorized"),row("partial","2026-12-02",4,6,"memorized"),row("future","2026-12-07",1,10,"memorized"),row("wrong","2026-12-04",1,10,"memorized",{studentId:"other"})];
 assert.deepEqual(deriveAbsenceTargetCandidates([target()],[absence()],records,"2026-12-05")[0].remaining,[{start:1,end:3},{start:7,end:10}]);
 assert.equal(deriveAbsenceTargetCandidates([target()],[absence()],records,"2026-12-08").length,0);
});

test("linked failed retry never creates a second missed session",()=>{
 const id="a1234567-1234-1234-1234-123456789abc";
 const ref={kind:"record",id,date:"2026-12-01",surahNumber:54,start:1,end:10};
 const notes=writeCatchupReference("teacher note",ref);
 assert.deepEqual(readCatchupReference(notes),ref);
 assert.equal(stripCatchupReference(notes),"teacher note");
 const items=deriveHifzCatchup([row(id,"2026-12-01",1,10),row("retry","2026-12-02",1,5,"not_memorized",{notes})],"2026-12-02");
 assert.equal(items.length,1);
 assert.equal(countCatchupDays(items),1);
 assert.deepEqual(items[0].remaining,[{start:1,end:10}]);
 assert.equal(validCatchupAttempt(ref,row("invalid","2026-12-02",1,11)),false);
});
test("an unmatched record reference cannot suppress an independently failed attempt",()=>{
 const ref={kind:"record",id:"a1234567-1234-1234-1234-123456789abc",date:"2026-12-01",surahNumber:54,start:1,end:10};
 const items=deriveHifzCatchup([row("retry","2026-12-02",1,5,"not_memorized",{notes:writeCatchupReference("",ref)})],"2026-12-02");
 assert.equal(items.length,1);
});

test("target retry is not a new failed lesson only when its target is verified",()=>{
 const id="b1234567-1234-1234-1234-123456789abc";
 const ref={kind:"target",id,date:"2026-12-03",surahNumber:54,start:1,end:10};
 const records=[row("retry","2026-12-04",1,5,"not_memorized",{notes:writeCatchupReference("",ref)})];
 assert.equal(deriveHifzCatchup(records,"2026-12-04").length,1);
 assert.equal(deriveHifzCatchup(records,"2026-12-04",[target({id})]).length,0);
});

test("confirmed historical absence retains original date, not later confirmation due date",()=>{
 const sessionId="c1234567-1234-1234-1234-123456789abc";
 const historical=target({assignedOn:"2026-12-10",dueOn:"2026-12-10",notes:"[QOS-ABSENCE:v1:"+sessionId+":2026-12-03]"});
 const absent=absence({sessionId});
 const items=deriveAbsenceTargetCandidates([historical],[absent],[row("partial","2026-12-05",1,4,"memorized")],"2026-12-10");
 assert.equal(items[0].date,"2026-12-03");
 assert.deepEqual(items[0].remaining,[{start:5,end:10}]);
 assert.equal(deriveAbsenceTargetCandidates([historical],[absence({sessionId:"unrelated"})],[],"2026-12-10").length,0);
 assert.equal(deriveAbsenceTargetCandidates([historical],[absent],[],"2026-12-09").length,0);
});
