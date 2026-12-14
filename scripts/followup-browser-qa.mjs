import assert from "node:assert/strict";
import {writeFileSync} from "node:fs";
import {PDFDocument} from "pdf-lib";

export const fixture=`
import React from "react";
import {createRoot} from "react-dom/client";
import {useLocation} from "wouter";
import PostLoginRedirect from "./src/pages/PostLoginRedirect";
import SmartPaperFollowup from "./src/pages/SmartPaperFollowup";
import {WebWorkProvider, useRememberPage} from "./src/contexts/WebWork";
import "./src/index.css";
history.replaceState({},"",sessionStorage.getItem("postLogin")?"/post-login?portal=admin":"/paper-followup");
function Screen(){useRememberPage();return <SmartPaperFollowup/>;}
function Route(){const [path]=useLocation();return path==="/post-login"?<PostLoginRedirect/>:path==="/paper-followup"?<Screen/>:<>Unexpected path</>;}
createRoot(document.getElementById("root")).render(<WebWorkProvider><Route/></WebWorkProvider>);
`;
export const auth=`const current=({session:{user:{id:"first"}},isSchoolAdmin:true,user:{id:sessionStorage.getItem("mockAccount")||"first"},activeRoleCodes:["school_admin"],school:{id:"school",name:"مدرسة الفرقان النموذجية"}});export const useAuth=()=>current;`;
export const db=`
const roster=Array.from({length:8},(_,i)=>({id:"p"+i,name:["عبد الرحمن بن سعيد","أحمد محمود","محمد الأمين عبد القادر بن يوسف","إلياس","مريم أحمد","عبد الله","خديجة خالد","موسى نور الدين"][i]}));
const classes=[{id:"one",name:"حلقة الفجر",teachers:[{id:"t",name:"إبراهيم سالم"}],branch:"المركز"},{id:"two",name:"حلقة النور",teachers:[{id:"b",name:"معلم التجربة"}],branch:"المركز"}];
const sheet={id:"1f3c82d4-9042-4c61-b698-a0c4ec51a9d2",classId:"two",className:"حلقة النور",teacherName:"معلم التجربة",roster,page:1,total:1,program:{new_hifz:{surah:112,start:1,end:4}},committed:false};
export function getSupabaseClient(){
 const c={select:()=>c,eq:()=>c,abortSignal:()=>c,maybeSingle:async()=>({data:{material:"aa".repeat(32)}})};
 return {from:()=>c,rpc:async(name,args)=>{
  if(name==="list_my_guardian_students")return {data:[]};
  if(name!=="get_paper_followup_workspace")throw Error("unexpected_mutation");
  return {data:{classes,sheets:[{...sheet,date:args.target_date}]}};
 }};
}`;
export async function checkFollowup(page){
  const second=page.locator('select').first();
  await second.selectOption("two");
  await page.locator('input[type=date]').first().fill("2026-12-10");
  await page.getByText("معاينة الكشف",{exact:true}).click();
  const svg=page.locator('svg[aria-label="كشف المتابعة الورقية"]:visible');
  assert.equal(await svg.locator("circle").count(),0);
  const paper=await svg.evaluate(el=>new XMLSerializer().serializeToString(el));
  const [popup]=await Promise.all([page.waitForEvent("popup"),page.getByText("طباعة جميع الكشوف").click()]);
  const pdf=await popup.pdf({preferCSSPageSize:true,printBackground:true});
  const doc=await PDFDocument.load(pdf);
  assert.equal(doc.getPageCount(),1);
  const {width,height}=doc.getPage(0).getSize();
  assert.ok(Math.abs(width-842)<2&&Math.abs(height-595)<2);
  if(process.env.QOS_QA_CAPTURE)writeFileSync(process.env.QOS_QA_CAPTURE+"/print.pdf",pdf);
  await popup.close();
  const data=await page.evaluate(async xml=>{
    const img=new Image();img.src=URL.createObjectURL(new Blob([xml],{type:"image/svg+xml"}));
    await img.decode();
    const canvas=document.createElement("canvas");canvas.width=1600;canvas.height=1130;
    const ctx=canvas.getContext("2d");ctx.drawImage(img,0,0,1600,1130);
    ctx.fillStyle="#15277d";ctx.font="43px DejaVu Sans";ctx.textAlign="center";
    ctx.fillRect(1262,333,22,22);
    for(let i=0;i<5;i++)ctx.fillText(String(i+1),[1055,925,795,665,545][i],359);
    return canvas.toDataURL("image/png").split(",")[1];
  },paper);
  const buffer=Buffer.from(data,"base64");
  if(process.env.QOS_QA_CAPTURE)writeFileSync(process.env.QOS_QA_CAPTURE+"/filled.png",buffer);
  await page.locator("input[type=file]").setInputFiles({name:"sheet.png",mimeType:"image/png",buffer});
  await page.getByText("قراءة الحضور والدرجات").click();
  const first=page.locator('h3').filter({hasText:"عبد الرحمن"}).locator("../..");
  await first.waitFor({timeout:8000});
  const marks=await first.locator("select").evaluateAll(nodes=>nodes.slice(0,6).map(s=>s.value));
  console.log("QOS_LEVELS",marks);
  assert.deepEqual(marks,["present","1","2","3","4","5"]);
  await first.locator("select").nth(1).selectOption("4");
  await first.getByLabel("ملاحظة الحضور").fill("ملاحظة لم تُعتمد");
  await page.waitForTimeout(300);
  assert.ok(!(await page.evaluate(()=>JSON.stringify(localStorage))).includes("ملاحظة"));
  const reopen=()=>page.goto("http://127.0.0.1:4179/paper-qa-fixture.html");
  await page.evaluate(()=>sessionStorage.setItem("postLogin","yes"));
  await reopen();
  await page.getByText(/استعدنا مسودتك/).waitFor({timeout:8000});
  assert.equal(await second.inputValue(),"two");
  assert.equal(await page.locator("input[type=date]").first().inputValue(),"2026-12-10");
  assert.equal(await first.getByLabel("ملاحظة الحضور").inputValue(),"ملاحظة لم تُعتمد");
  assert.equal(await first.locator("select").nth(1).inputValue(),"4");
  assert.equal(await page.getByText("اعتماد الكشف وتسجيل المتابعة").isDisabled(),true);
  const packet=await PDFDocument.create();
  const image=await packet.embedPng(buffer);
  packet.addPage([842,595]);
  packet.addPage([842,595]).drawImage(image,{x:13,y:10,width:816,height:575});
  await page.locator("input[type=file]").setInputFiles({name:"two.pdf",mimeType:"application/pdf",buffer:Buffer.from(await packet.save())});
  await page.getByLabel("صفحة الملف").selectOption("2");
  await page.getByText("قراءة الحضور والدرجات").click();
  await first.waitFor({timeout:10000});
  assert.equal(await first.locator("select").nth(3).inputValue(),"3");
  await first.getByLabel("ملاحظة الحضور").fill("الصفحة الثانية");
  await page.waitForTimeout(300);
  await reopen();
  await page.getByText(/استعدنا مسودتك/).waitFor({timeout:12000});
  assert.equal(await first.getByLabel("ملاحظة الحضور").inputValue(),"الصفحة الثانية");
  assert.equal(await page.getByLabel("صفحة الملف").inputValue(),"2");
  console.log("QOS_PDF: restored second page, mark and note through post-login");
  await page.evaluate(()=>{sessionStorage.removeItem("postLogin");sessionStorage.setItem("mockAccount","second");});
  await reopen();
  await page.locator("select option[value=one]").first().waitFor({state:"attached"});
  assert.equal(await second.inputValue(),"one");
  assert.equal(await page.locator('h3').filter({hasText:"عبد الرحمن"}).count(),0);
  console.log("QOS_FOLLOWUP: A4, five levels, encrypted source + notes, reapproval, account isolation passed");
}
