import test from "node:test";
import assert from "node:assert/strict";
import { normalizeWhatsAppPhone, whatsappDraftUrl, individualSessionMessage, classSessionMessage } from "../client/src/lib/whatsapp-session.ts";

test("Algerian mobile and international phone formats are normalized", () => {
  assert.equal(normalizeWhatsAppPhone("0550 123 456"), "213550123456");
  assert.equal(normalizeWhatsAppPhone("٠٥٥٠ ١٢٣ ٤٥٦"), "213550123456");
  assert.equal(normalizeWhatsAppPhone("۰۵۵۰ ۱۲۳ ۴۵۶"), "213550123456");
  assert.equal(normalizeWhatsAppPhone("+213 550 123 456"), "213550123456");
  assert.equal(normalizeWhatsAppPhone("00213 550 123 456"), "213550123456");
  for (const invalid of ["", "123", "0000000000", "https://example.test", "+213abc"]) assert.equal(normalizeWhatsAppPhone(invalid), null);
  assert.throws(() => whatsappDraftUrl("message", ""));
});
test("draft URLs encode the message and never invoke automatic sending", () => {
  const url = new URL(whatsappDraftUrl("السلام & ?", "0550123456"));
  assert.equal(url.origin, "https://wa.me");
  assert.equal(url.pathname, "/213550123456");
  assert.equal(url.searchParams.get("text"), "السلام & ?");
});
test("group summaries omit individual names, phone numbers, Quran grades and notes", () => {
  const report = {id:"id",name:"PRIVATE NAME",guardian:"PRIVATE GUARDIAN",phone:"213550123456",attendance:"غائب",quran:["PRIVATE GRADE"],notes:["PRIVATE NOTE"]};
  const group = classSessionMessage("school", "class", "2026-12-03", [report]);
  for (const secret of [report.name,report.guardian,report.phone,...report.quran,...report.notes]) assert.ok(!group.includes(secret));
  assert.match(group,/غائب: 1/);
  const individual = individualSessionMessage("school","2026-12-03",report,true);
  assert.ok(individual.includes(report.name));
  assert.ok(!individual.includes(report.notes[0]));
  assert.ok(individualSessionMessage("school","2026-12-03",report,true,true).includes(report.notes[0]));
  assert.ok(!individualSessionMessage("school","2026-12-03",report,false).includes(report.quran[0]));
});
