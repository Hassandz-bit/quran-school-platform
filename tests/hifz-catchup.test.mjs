import test from "node:test";
import assert from "node:assert/strict";
import { deriveHifzCatchup, subtractVerseRange, countCatchupDays } from "../client/src/lib/hifz-catchup.ts";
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
