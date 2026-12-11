import test from "node:test";
import assert from "node:assert/strict";
import {loadGuardianModule} from "../client/src/lib/guardian-module-load.ts";
test("finance failure never blocks academic results",async()=>{
 const result={},statuses={};
 const run=(key,fetch)=>loadGuardianModule(fetch,()=>true,v=>{result[key]=v},v=>{statuses[key]=v});
 await Promise.all([run("academic",async()=>[1,2]),run("finance",async()=>{throw Error("offline")})]);
 assert.deepEqual(result,{academic:[1,2]});assert.deepEqual(statuses,{academic:"ready",finance:"error"});
 await run("finance",async()=>42);
 assert.deepEqual(result,{academic:[1,2],finance:42});
});
test("old child responses are discarded after switching students",async()=>{
 let current=true;const values=[],statuses=[];let resolve;
 const pending=loadGuardianModule(()=>new Promise(r=>{resolve=r}),()=>current,v=>values.push(v),v=>statuses.push(v));
 current=false;resolve("old-child");await pending;
 assert.deepEqual(values,[]);assert.deepEqual(statuses,["loading"]);
});
test("a failing stale request does not update the new child error",async()=>{
 let current=true;const statuses=[];let reject;
 const pending=loadGuardianModule(()=>new Promise((_,r)=>{reject=r}),()=>current,()=>assert.fail(),v=>statuses.push(v));
 current=false;reject(Error("old"));await pending;
 assert.deepEqual(statuses,["loading"]);
});
