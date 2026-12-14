import test from "node:test";
import assert from "node:assert/strict";
import { importKey, openWork, safePage, pageForPortal, lifetime } from "../client/src/lib/web-work.ts";

test("restores only internal work paths and allowed tabs, never a credential or an external URL",()=>{
  const path=safePage("/students","?tab=active&access_token=abc&password=bad&next=/login");
  assert.equal(path,"/students?tab=active");
  for(const unsafe of ["/reset-password","/login","/post-login","/accept-invite","//other","https://evil.invalid","/students/../login","/teacher?token=bad","/students%2f","/paper-followup?abc"]){
    assert.equal(safePage(unsafe),"");
    assert.equal(pageForPortal(unsafe,"/dashboard"),"/dashboard");
  }
  assert.equal(pageForPortal("/parent/notifications","/dashboard"),"/dashboard");
  assert.equal(pageForPortal("/paper-followup","/attendance"),"/attendance");
  assert.equal(pageForPortal("/memorization/hifz?tab=past","/attendance"),"/memorization/hifz?tab=past");
  assert.equal(pageForPortal("/paper-followup","/dashboard"),"/paper-followup");
  assert.equal(pageForPortal("/finance/payments","/parent"),"/parent");
  assert.equal(pageForPortal("/staff/payroll","/finance"),"/staff/payroll");
});

test("encrypted work resumes once and keeps page-specific values after a second sign-in",async()=>{
  const key=await importKey("ab".repeat(32));
  const cache=new Map();
  const storage={getItem:k=>cache.get(k),setItem:(k,v)=>cache.set(k,v)};
  const work=await openWork("account:school",key,storage,assert.fail);
  const flushed=new Promise(resolve=>{storage.setItem=(k,v)=>{cache.set(k,v);resolve();};});
  work.write("@","last","/students/new");
  work.write("/students/new","name","اسم التلميذ");
  work.write("/students","filter","active");
  work.write("/students","filter","graduate");
  await flushed;
  assert.ok(![...cache.values()][0].includes("اسم التلميذ"));
  const restored=await openWork("account:school",key,storage,assert.fail);
  assert.equal(restored.read("/students/new","name"),"اسم التلميذ");
  assert.equal(restored.read("/students","filter"),"graduate");
  assert.equal(restored.resume("/dashboard"),"/students/new");
  assert.equal(restored.resume("/dashboard"),"/dashboard");
  assert.equal(restored.read("/students","name"),undefined);
  restored.clear("/students/new");
  assert.equal(restored.read("/students/new","name"),undefined);
  assert.equal(restored.read("/students","filter"),"graduate");
});

test("refuses a copied snapshot in a different school, wrong keys, tampering, expired drafts and blocked writes",async()=>{
  const key=await importKey("ab".repeat(32)), other=await importKey("be".repeat(32));
  let sealed,failures=0,done;
  const flushed=new Promise(r=>{done=r;});
  const storage={getItem:()=>sealed,setItem:(_,v)=>{sealed=v;done();}};
  const start=(scope,k)=>openWork(scope,k,storage,()=>failures++);
  const work=await start("original",key);
  work.write("/students","filter","value");
  await flushed;
  assert.equal((await start("foreign",key)).read("/students","filter"),undefined);
  assert.equal((await start("original",other)).read("/students","filter"),undefined);
  const previous=Date.now;
  try{
    const date=Date.now()+lifetime+1000;Date.now=()=>date;
    assert.equal((await start("original",key)).read("/students","filter"),undefined);
  }finally{Date.now=previous;}
  sealed=sealed.slice(0,18)+"##"+sealed.slice(20);
  assert.equal((await start("original",key)).read("/students","filter"),undefined);
  assert.equal(failures,3);
  const error=new Promise(resolve=>{storage.setItem=()=>{throw Error("quota");};openWork("other",key,{...storage,getItem:()=>null},resolve).then(w=>w.write("/students","x",1));});
  await error;
});
