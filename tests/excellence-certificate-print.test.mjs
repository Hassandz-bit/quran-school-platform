import test from "node:test";
import assert from "node:assert/strict";
import { printExcellenceCertificate } from "../client/src/lib/excellence-certificate.ts";

const certificate={id:"qa-certificate",studentName:"<script>test</script>",raceTitle:"تحدي الحفظ",schoolName:"مدرسة الاختبار",kind:"hifz",award:"winner",rank:1,issuedAt:"2026-12-09T08:00:00Z"};
function fixture(){
 const element=tag=>({tag,children:[],textContent:"",appendChild(child){this.children.push(child);}});
 const document={head:element("head"),body:element("body"),documentElement:{},createElement:element};
 let printed=0;
 const popup={document,opener:{},focus(){},print(){printed++;}};
 return {document,popup,printed:()=>printed};
}
test("Arabic winner certificate prints A4 landscape with safe plain text",()=>{
 const f=fixture();globalThis.window={open:()=>f.popup};
 try{
  assert.equal(printExcellenceCertificate(certificate,true),true);
  assert.equal(f.document.documentElement.dir,"rtl");
  assert.match(f.document.head.children[0].textContent,/size:A4 landscape/);
  const copy=f.document.body.children[0].children[0].children.map(e=>e.textContent);
  assert.ok(copy.includes("شهادة التميز في الحفظ"));
  assert.ok(copy.includes(certificate.studentName));
  assert.ok(f.document.body.children[0].children[0].children.some(e=>e.className==="rank-medal rank-1"));
  assert.match(f.document.head.children[0].textContent,/--lattice/);
  assert.ok(copy.includes("لحصوله على المركز 1"));
  assert.ok(copy.some(x=>x.includes(certificate.id)));
  assert.equal(f.popup.opener,null);
  assert.equal(f.printed(),1);
 }finally{delete globalThis.window;}
});
test("English participation certificate has no rank; blocked popup is handled",()=>{
 const f=fixture();globalThis.window={open:()=>f.popup};
 try{
  assert.equal(printExcellenceCertificate({...certificate,award:"participation",rank:null},false),true);
  assert.equal(f.document.documentElement.dir,"ltr");
  const copy=f.document.body.children[0].children[0].children.map(e=>e.textContent);
  assert.ok(copy.includes("Participation certificate"));
  assert.ok(copy.includes("In recognition of participation"));
  assert.ok(!copy.some(x=>x.includes("For achieving rank")));
  globalThis.window={open:()=>null};
  assert.equal(printExcellenceCertificate(certificate,true),false);
 }finally{delete globalThis.window;}
});
