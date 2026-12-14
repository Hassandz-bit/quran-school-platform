import test from "node:test";
import assert from "node:assert/strict";
import {paperCatchupCandidates,paperCatchupDays,paperCatchupMatches,paperCatchupAttemptsValid} from "../client/src/lib/paper-hifz-catchup.ts";
const id="a1234567-1234-1234-1234-123456789abc";
const row=(id,studentId,recordDate,ayahStart,ayahEnd,recitationResult)=>({id,studentId,recordDate,createdAt:recordDate+"T10:00:00Z",sessionType:"new_hifz",surahNumber:54,ayahStart,ayahEnd,rating:4,recitationResult});
const ctx={records:[row(id,"s","2026-12-01",1,10,"not_memorized"),row("b","s","2026-12-02",4,6,"memorized"),row("c","other","2026-12-01",1,10,"not_memorized")],targets:[],absences:[]};
const attempt={sourceKind:"record",sourceId:id,sourceDate:"2026-12-01",surah:54,start:1,end:3,mark:"5",errors:0,notes:""};
test("paper supplement uses the same remaining verses and unique days as teacher roster",()=>{
 const items=paperCatchupCandidates(ctx,"s","2026-12-03");
 assert.equal(items.length,1);assert.equal(paperCatchupDays(items),1);
 assert.deepEqual(items[0].remaining,[{start:1,end:3},{start:7,end:10}]);
 assert.equal(paperCatchupMatches(attempt,items),true);
 assert.equal(paperCatchupMatches({...attempt,end:5},items),false);
 assert.equal(paperCatchupCandidates(ctx,"s","2026-12-01").length,0);
});
test("supplement rejects absent, overlapping, incomplete, or future assessments",()=>{
 assert.equal(paperCatchupAttemptsValid([attempt],"2026-12-03","present"),true);
 assert.equal(paperCatchupAttemptsValid([attempt],"2026-12-03","absent"),false);
 assert.equal(paperCatchupAttemptsValid([attempt,{...attempt,start:3,end:4}],"2026-12-03","present"),false);
 assert.equal(paperCatchupAttemptsValid([attempt],"2026-12-03","present",{surah:54,start:3,end:8}),false);
 assert.equal(paperCatchupAttemptsValid([{...attempt,mark:""}],"2026-12-03","present"),false);
 assert.equal(paperCatchupAttemptsValid([{...attempt,sourceDate:"2026-12-04"}],"2026-12-03","present"),false);
 assert.equal(paperCatchupAttemptsValid([attempt,{...attempt,start:7,end:10}],"2026-12-03","late"),true);
 assert.equal(paperCatchupAttemptsValid([],"2026-12-03","absent"),true);
});
