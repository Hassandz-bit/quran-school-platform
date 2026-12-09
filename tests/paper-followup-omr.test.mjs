import test from "node:test";
import assert from "node:assert/strict";
import { PAGE_W,PAGE_H,ROW_Y,ROW_STEP,MARKERS,groups,markX,sheetBits,bitPoint,chooseMark,readFollowupPixels,matchFollowupPixels } from "../client/src/lib/paper-followup.ts";
const sheet={id:"1f3c82d4-9042-4c61-b698-a0c4ec51a9d2",classId:"class",className:"test",teacherName:"test",date:"2026-12-09",roster:[{id:"a",name:"A"},{id:"b",name:"B"}],page:1,total:1,committed:false};
function raster(){
 const width=PAGE_W,height=PAGE_H,data=new Uint8ClampedArray(width*height*4).fill(255);
 const fill=(x,y,r)=>{for(let j=Math.round(y-r);j<=y+r;j++)for(let i=Math.round(x-r);i<=x+r;i++){const p=(j*width+i)*4;data[p]=data[p+1]=data[p+2]=0;}};
 for(const [x,y] of MARKERS)fill(x,y,12);
 for(const [i,b] of sheetBits(sheet.id).entries())if(b){const p=bitPoint(i);fill(p.x,p.y,3);}
 for(const g of groups){fill(markX(g,0),ROW_Y,5);if(g.id==="attendance"){fill(markX(g,1),ROW_Y+ROW_STEP,5);fill(markX(g,2),ROW_Y+ROW_STEP,5);}}
 return {width,height,data};
}
test("OMR reads only the issued identity, all six marked columns, and flags blank/multiple marks",()=>{
 const p=raster(),r=readFollowupPixels(p,sheet);
 for(const g of groups)assert.equal(r[0].marks[g.id],g.options[0]);
 assert.equal(r[0].uncertain.length,0);
 assert.equal(r[1].marks.attendance,"");assert.equal(r[1].uncertain.length,groups.length);
 assert.throws(()=>readFollowupPixels(p,{...sheet,id:"0f3c82d4-9042-4c61-b698-a0c4ec51a9d2"}),/identity/);
});
test("uncertain mark heuristic never supplies a default grade",()=>{
 assert.equal(chooseMark([0,.1,0],["a","b","c"]),"");
 assert.equal(chooseMark([.4,.3,0],["a","b","c"]),"");
 assert.equal(chooseMark([.4,.14,0],["a","b","c"]),"");
 assert.equal(chooseMark([.03,.7,.04],["a","b","c"]),"b");
});

test("auto-match identifies the correct page independent of selection and rejects unknown or duplicate identities",()=>{
 const p=raster();
 const other={...sheet,id:"0f3c82d4-9042-4c61-b698-a0c4ec51a9d2",page:2};
 const match=matchFollowupPixels(p,[other,sheet]);
 assert.equal(match.sheet.id,sheet.id);
 assert.deepEqual(match.readings,readFollowupPixels(p,sheet));
 assert.throws(()=>matchFollowupPixels(p,[other]),/identity/);
 assert.throws(()=>matchFollowupPixels(p,[sheet,sheet]),/identity/);
 const archived={...sheet,committed:true};
 assert.equal(matchFollowupPixels(p,[other,archived]).sheet.committed,true);
});

import { weeklyDates,prepareWeeklySheets } from "../client/src/lib/paper-followup-week.ts";
test("weekly dates cross month and year boundaries, invalid inputs are rejected",()=>{
 assert.deepEqual(weeklyDates("2026-12-29"),["2026-12-29","2026-12-30","2026-12-31","2027-01-01","2027-01-02","2027-01-03","2027-01-04"]);
 assert.deepEqual(weeklyDates("2026-02-30"),[]);
 assert.deepEqual(weeklyDates(""),[]);
});
test("weekly preparation only issues selected missing days, retries safely and orders pages",async()=>{
 const p=(date,page)=>({id:date+"-"+page,date,page});
 const existing=new Map([["2026-12-09",[p("2026-12-09",2),p("2026-12-09",1)]]]);const issued=[];
 const read=async date=>existing.get(date)??[];
 const issue=async date=>{issued.push(date);if(date==="2026-12-12")throw Error("offline");existing.set(date,[p(date,1)]);};
 const dates=["2026-12-12","2026-12-09","2026-12-11","2026-12-11","2026-12-30"];
 const result=await prepareWeeklySheets("2026-12-09",dates,read,issue);
 assert.deepEqual(result.sheets.map(s=>s.id),["2026-12-09-1","2026-12-09-2","2026-12-11-1"]);
 assert.deepEqual(result.failures,["2026-12-12"]);assert.deepEqual(issued,["2026-12-11","2026-12-12"]);
 await prepareWeeklySheets("2026-12-09",dates,read,issue);
 assert.deepEqual(issued,["2026-12-11","2026-12-12","2026-12-12"]);
});
test("weekly preparation rejects mismatched or duplicate page identity",async()=>{
 const d="2026-12-09",p={id:"same",date:d,page:1};
 for(const records of [[p,p],[{...p,date:"2026-12-10"}]]) {
 const r=await prepareWeeklySheets(d,[d],async()=>records,async()=>assert.fail("must not issue"));
 assert.deepEqual(r.sheets,[]);assert.deepEqual(r.failures,[d]);
 }
});
