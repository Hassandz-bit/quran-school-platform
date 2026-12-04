import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const code=readFileSync(new URL('../client/public/sw.js',import.meta.url),'utf8');
async function notify(payload) {
 const handlers={},shown=[];let work;
 const context={URL,self:{location:{origin:'https://school.test'},addEventListener:(name,fn)=>handlers[name]=fn,registration:{showNotification:async (title,options)=>shown.push({title,...options})}}};
 vm.runInNewContext(code,context);
 handlers.push({data:{json:()=>payload},waitUntil:p=>work=p});await work;
 return shown[0];
}
test('phone notifications respect mute and keep names in supplied text',async()=>{
 const normal=await notify({title:'غياب',body:'أحمد غائب',silent:false,url:'/parent/students/123'});
 assert.equal(normal.body,'أحمد غائب');assert.equal(normal.silent,false);
 const muted=await notify({silent:true});assert.equal(muted.silent,true);
});
test('push payload cannot navigate outside guardian portal and text is bounded',async()=>{
 const n=await notify({url:'https://evil.test/parent',body:'x'.repeat(5000)});
 assert.equal(n.data.url,'/parent');assert.equal(n.body.length,240);
});

test('malformed and missing payloads display a neutral notification without collapsing unrelated alerts',async()=>{
 for(const payload of [null,[],42,'unexpected',{}]) {
  const n=await notify(payload);
  assert.equal(n.title,'إشعار من المدرسة');
  assert.equal(n.data.url,'/parent');
  assert.equal(n.tag,undefined);
 }
});
test('parent route prefix lookalikes are rejected and explicit tags are preserved',async()=>{
 const n=await notify({url:'/parent-admin',tag:'phone-123'});
 assert.equal(n.data.url,'/parent');assert.equal(n.tag,'phone-123');
 const valid=await notify({url:'/parent/students/123?tab=learning'});
 assert.equal(valid.data.url,'/parent/students/123?tab=learning');
});
