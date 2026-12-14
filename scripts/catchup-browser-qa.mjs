// QOS_CATCHUP=1 CHROMIUM_PATH=/usr/bin/chromium node scripts/paper-browser-qa.mjs
// Uses a disposable, network-isolated qsp-catchup-release:postgres container with
// the test school fixture, migrations and Poppler. Never connects to Supabase.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { PDFDocument, rgb } from "pdf-lib";
import { fixture, auth as mock } from "./followup-browser-qa.mjs";
export { fixture };
const school = "10000000-0000-4000-8000-000000000001",
  classId = randomUUID();
export const auth = mock.replace('"school"', JSON.stringify(school));
export const db = `
export function getSupabaseClient(){
 const c={select:()=>c,eq:()=>c,abortSignal:()=>c,maybeSingle:async()=>({data:{material:"aa".repeat(32)}})};
 return {from:()=>c,rpc:async(name,args)=>name==="list_my_guardian_students"?{data:[]}:window.qaRpc(name,args)};
}`;
function sql(input) {
  return execFileSync(
    "docker",
    [
      "exec",
      "-i",
      "qsp-catchup-release",
      "psql",
      "-qAtX",
      "-v",
      "ON_ERROR_STOP=1",
      "-U",
      "postgres",
      "-d",
      "quran_test",
    ],
    { input, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
  ).trim();
}
const allow = {
  get_paper_followup_workspace: "target_school_id:uuid target_date:date",
  issue_paper_followup_sheets:
    "target_school_id:uuid target_class_id:uuid target_teacher_id:uuid target_date:date target_program:jsonb",
  get_paper_hifz_catchup_context: "target_school_id:uuid target_sheet_id:uuid",
  commit_paper_hifz_packet:
    "target_school_id:uuid target_sheet_id:uuid target_digest:text target_rows:jsonb target_scans:jsonb",
  get_paper_hifz_scan: "target_school_id:uuid target_sheet_id:uuid target_page:integer",
};
let saved;
function rpc(name, args) {
  assert.ok(Object.hasOwn(allow, name));
  assert.equal(args.target_school_id, school);
  const params = allow[name].split(" ").map((s) => {
    const [k, t] = s.split(":");
    return "(j->" + (t === "jsonb" ? "" : ">") + "'" + k + "')::" + t;
  });
  const encoded = Buffer.from(JSON.stringify(args)).toString("base64");
  const data = JSON.parse(
    sql(`set role authenticated;
 set request.jwt.claim.sub='60000000-0000-4000-8000-000000000001';
 set request.jwt.claims='{"sub":"60000000-0000-4000-8000-000000000001","role":"authenticated"}';
 select public.${name}(${params.join(",")}) from (select convert_from(decode('${encoded}','base64'),'UTF8')::jsonb j) v;`),
  );
  if (name === "commit_paper_hifz_packet") saved = [name, args, data];
  return { data };
}
export async function prepare(page) {
  assert.equal(
    execFileSync("docker", ["inspect", "-f", "{{.HostConfig.NetworkMode}}", "qsp-catchup-release"], {
      encoding: "utf8",
    }).trim(),
    "none",
  );
  sql(`do $qa$
declare
 sc constant uuid:='10000000-0000-4000-8000-000000000001';
 br constant uuid:='20000000-0000-4000-8000-000000000001';
 adm constant uuid:='60000000-0000-4000-8000-000000000001';
 tch constant uuid:='60000000-0000-4000-8000-000000000003';
 d date:=(statement_timestamp() at time zone 'Africa/Algiers')::date;
 cl uuid:='${classId}'; t uuid:=gen_random_uuid(); st uuid:=gen_random_uuid();
 sheet uuid; rows jsonb;

begin
 perform set_config('request.jwt.claim.sub',adm::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',adm,'role','authenticated')::text,true);
 insert into public.classes(id,school_id,branch_id,name,code,status,created_by)
 values(cl,sc,br,'حلقة النور','QP_'||upper(substr(replace(cl::text,'-',''),1,8)),'active',adm);
 insert into public.teachers(id,school_id,branch_id,first_name,last_name,gender,status,created_by)
 values(t,sc,br,'إبراهيم','سالم','male','active',adm);
 insert into public.class_teachers(school_id,branch_id,class_id,teacher_id,status) values(sc,br,cl,t,'active');
 insert into public.students(id,school_id,branch_id,class_id,first_name,last_name,birth_date,gender,guardian_name,guardian_relation,guardian_phone,status,created_by,start_date)
 values(st,sc,br,cl,'عبد الرحمن','بن سعيد',date '2016-01-01','male','Synthetic Guardian','father','0550000000','active',adm,d-11);
 for i in 1..9 loop
  perform public.issue_paper_followup_sheets(sc,cl,t,d-i,'{}');
  select id into strict sheet from excellence_private.paper_followup_sheets where class_id=cl and session_date=d-i;
  rows:=jsonb_build_array(jsonb_build_object('studentId',st,'attendance','present','quran',jsonb_build_array(
   jsonb_build_object('kind','new_hifz','rating',1,'result','not_memorized','surah',2,'start',1+(9-i)*12,'end',(10-i)*12,'errors',1))));
  perform public.commit_paper_followup_sheet(sc,sheet,encode(sha256(sheet::text::bytea),'hex'),rows);
 end loop;
 perform public.issue_paper_followup_sheets(sc,cl,t,d,'{}');
end $qa$;`);
  await page.exposeFunction("qaRpc", rpc);
  page.setDefaultTimeout(12000);
}
function capture(name, data) {
  if (process.env.QOS_QA_CAPTURE) writeFileSync(process.env.QOS_QA_CAPTURE + "/" + name, data);
}
async function fill(pdf) {
  const doc = await PDFDocument.load(pdf);
  assert.equal(doc.getPageCount(), 3);
  const [parent, one, two] = doc.getPages();
  const { width, height } = parent.getSize();
  assert.ok(Math.abs(width - 842) < 2 && Math.abs(height - 595) < 2);
  const scale = (194 * 72) / 25.4 / 1130,
    color = rgb(0.08, 0.13, 0.36);
  const position = (x, y) => ({
    x: (width - 1600 * scale) / 2 + x * scale,
    y: height - (7 * 72) / 25.4 - y * scale,
  });
  const block = (p, x, y, w = 22, h = 22) =>
    p.drawRectangle({ ...position(x - w / 2, y + h / 2), width: w * scale, height: h * scale, color });
  const digit = (p, x, y, n) => p.drawText(String(n), { ...position(x - 12, y + 15), size: 43 * scale, color });
  block(parent, 1273, 343);
  for (const x of [1055, 925, 795, 665, 545]) block(parent, x, 343, 27, 5);
  // A partial pass, a full retry and another full pass on a second page.
  digit(one, 420, 319, 5);
  digit(one, 805, 319, 2);
  digit(one, 622, 319, 9);
  digit(one, 420, 408, 1);
  block(one, 876, 408);
  digit(two, 420, 319, 4);
  block(two, 876, 319);
  return Buffer.from(await doc.save());
}
async function photo(page, buffer, index) {
  const png = execFileSync(
    "pdftoppm",
    ["-f", String(index), "-l", String(index), "-singlefile", "-scale-to", "2050", "-png", "-"],
    { input: buffer, maxBuffer: 12 * 1024 * 1024 },
  );
  const jpg = await page.evaluate(async (data) => {
    const img = new Image();
    img.src = "data:image/png;base64," + data;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = 2160;
    c.height = 1570;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#eee";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.save();
    ctx.translate(1080, 785);
    ctx.rotate(0.026);
    ctx.transform(1, 0.006, -0.009, 1, 0, 0);
    ctx.drawImage(img, -img.width / 2, -img.height / 2);
    ctx.restore();
    const shadow = ctx.createLinearGradient(0, 0, c.width, c.height);
    shadow.addColorStop(0, "rgba(0,0,0,.28)");
    shadow.addColorStop(0.57, "rgba(0,0,0,0)");
    shadow.addColorStop(1, "rgba(0,0,0,.19)");
    ctx.fillStyle = shadow;
    ctx.fillRect(0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.67).split(",")[1];
  }, png.toString("base64"));
  return Buffer.from(jpg, "base64");
}
export async function checkFollowup(page) {
  const text = (s) => page.getByText(s, { exact: true });
  await page.locator("select").first().selectOption(classId);
  await text("الطباعة الأسبوعية للكشوف").click();
  const weekly = page.locator("details").filter({ hasText: "الطباعة الأسبوعية للكشوف" });
  await weekly.locator("select").selectOption({ index: 1 });
  for (const i of [0, 1]) await weekly.locator("input[type=checkbox]").nth(i).check();
  await text("تجهيز كشوف الأيام المحددة").click();
  const [bundle] = await Promise.all([
    page.waitForEvent("popup"),
    weekly.getByText("طباعة الكشوف مع المستدرك").click(),
  ]);
  await bundle.locator("svg").nth(5).waitFor();
  const packet = await bundle.pdf({ preferCSSPageSize: true, printBackground: true });
  assert.equal((await PDFDocument.load(packet)).getPageCount(), 6);
  await bundle.close();
  console.log("QOS_PACKET: weekly 2-day 6-page packet");
  const [print] = await Promise.all([page.waitForEvent("popup"), text("طباعة الكشوف مع المستدرك").first().click()]);
  await print.locator("svg").nth(2).waitFor();
  const original = await print.pdf({ preferCSSPageSize: true, printBackground: true });
  await print.close();
  capture("packet.pdf", original);
  const filled = await fill(original);
  capture("marked.pdf", filled);
  const jpg = await photo(page, filled, 2);
  capture("photo.jpg", jpg);
  console.log("QOS_PACKET: three A4 pages printed and marked");
  const upload = page.getByLabel("رفع كشف مصور أو PDF");
  const recognize = text("قراءة الحضور والدرجات");
  const input = { name: "scans.pdf", mimeType: "application/pdf", buffer: filled };
  await upload.setInputFiles(input);
  await recognize.click();
  await text("قراءة الملاحق من الملف نفسه").waitFor();
  const row = page.locator("h3").filter({ hasText: "عبد الرحمن" }).locator("../..");
  const marks = await row.locator("select").evaluateAll((ns) => ns.slice(0, 6).map((n) => n.value));
  console.log("QOS_PACKET main", marks);
  assert.deepEqual(marks, ["present", "skip", "skip", "skip", "skip", "skip"]);
  await page.setViewportSize({ width: 390, height: 844 });
  const scan = page.getByLabel("رفع صفحات المستدرك");
  await scan.setInputFiles({ name: "phone.jpg", mimeType: "image/jpeg", buffer: jpg });
  await page.getByText(/مقاطع للمعاينة/).waitFor();
  const readings = () =>
    page
      .locator("div.grid")
      .filter({ has: page.locator('select option[value="fail"]') })
      .evaluateAll((nodes) =>
        nodes
          .filter((n) => n.querySelector("input[type=number]") && n.querySelectorAll("select").length === 1)
          .map((n) => Array.from(n.querySelectorAll("input,select")).map((c) => c.value)),
      );
  console.log("QOS_PACKET photo", await readings(), await page.getByText(/مقاطع للمعاينة/).innerText());
  assert.deepEqual(await readings(), [
    ["2", "9", "5", "0"],
    ["13", "24", "1", "0"],
  ]);
  await text("قراءة الملاحق من الملف نفسه").click();
  await page.getByText(/صفحات الملحق المرفقة 2 \/ 2/).waitFor();
  const expected = [
    ["2", "9", "5", "0"],
    ["13", "24", "1", "0"],
    ["97", "108", "4", "0"],
  ];
  assert.deepEqual(await readings(), expected);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  const commit = text("اعتماد الكشف وتسجيل المتابعة");
  assert.ok(await commit.isDisabled());
  await page.waitForTimeout(400);
  await page.goto("http://127.0.0.1:4179/paper-qa-fixture.html");
  await page.getByText(/استعدنا مسودتك/).waitFor();
  assert.deepEqual(await readings(), expected);
  assert.ok(await commit.isDisabled());
  await page.getByLabel(/راجعت الكشف الأصلي/).check();
  await commit.click();
  await text("تنزيل ملحق المستدرك 2").waitFor();
  assert.equal(saved[2].catchup, 3);
  assert.equal(saved[2].attendance, 1);
  assert.equal(rpc(saved[0], saved[1]).data.replayed, true);
  const [download] = await Promise.all([page.waitForEvent("download"), text("تنزيل ملحق المستدرك 2").click()]);
  assert.equal(await download.failure(), null);
  await page.setViewportSize({ width: 1280, height: 900 });
  await upload.setInputFiles(input);
  await recognize.click();
  await page.getByText(/هذا الكشف معتمد مسبقًا/).waitFor();
  assert.equal(
    sql(
      `select count(*) from public.memorization_records where class_id='${classId}' and notes like '%[QOS-CATCHUP:%'`,
    ),
    "3",
  );
  console.log(
    "QOS_PACKET: mobile, PDF, simulated photo, draft, authenticated commit, archive, duplicate passage & re-upload passed",
  );
}
