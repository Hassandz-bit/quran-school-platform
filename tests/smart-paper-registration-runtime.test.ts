import { describe, expect, test, vi } from "vitest";
import { SMART_PAPER_MAX_BYTES, normalizePaperName, isSmartPaperPdf, validPaperGuardianInvite, findPaperDuplicateStudent, paperSubmissionIdFromDigest, registerPaperStudent } from "@/lib/smart-paper-registration";

function pdfMock(name: string, payload: string, size = payload.length) {
 const bytes = new TextEncoder().encode(payload);
 return {
  name, size, type:"application/pdf",
  slice: (start: number, end?: number) => ({
   arrayBuffer: async () => bytes.slice(start,end).buffer,
   text: async () => new TextDecoder().decode(bytes.slice(start,end)),
  }),
  text: async () => payload,
 } as unknown as File;
}

describe("paper PDF and guardian privacy rules",()=>{
 test("accepts a bounded PDF with magic header and EOF marker",async()=>{
  expect(await isSmartPaperPdf(pdfMock("school.pdf","%PDF-1.7\n1 0 obj\nendobj\n%%EOF\n"))).toBe(true);
 });
 test("rejects invalid extensions, hidden executable PDF features and malformed PDFs",async()=>{
  expect(await isSmartPaperPdf(pdfMock("school.txt","%PDF-1.7\n%%EOF"))).toBe(false);
  expect(await isSmartPaperPdf(pdfMock("school.pdf","not a pdf\n%%EOF"))).toBe(false);
  expect(await isSmartPaperPdf(pdfMock("school.pdf","%PDF-1.7\ntrailer"))) .toBe(false);
  expect(await isSmartPaperPdf(pdfMock("school.pdf","%PDF-1.7\n/Encrypt 3 0 R\n%%EOF"))).toBe(false);
  expect(await isSmartPaperPdf(pdfMock("school.pdf","%PDF-1.7\n/JavaScript\n%%EOF"))).toBe(false);
  expect(await isSmartPaperPdf(pdfMock("school.pdf","%PDF-1.7\n%%EOF",SMART_PAPER_MAX_BYTES+1))).toBe(false);
 });
 test("guardian invitation requires separate email confirmation and staff approval",()=>{
  expect(validPaperGuardianInvite("guardian@example.org","guardian@example.org",false)).toBe(false);
  expect(validPaperGuardianInvite("guardian@example.org","other@example.org",true)).toBe(false);
  expect(validPaperGuardianInvite("invalid","invalid",true)).toBe(false);
  expect(validPaperGuardianInvite("Guardian@Example.Org ","guardian@example.org",true)).toBe(true);
 });
 test("Arabic normalization handles marks and excess whitespace",()=>{
  expect(normalizePaperName(" مُحمّد   عَلي ")).toBe(normalizePaperName("محمد علي"));
 });
 test("looks for possible duplicates only within school and birth date, never silently merges",async()=>{
  const rows=[{id:"existing",first_name:"مُحمّد",last_name:"العابد",birth_date:"2015-01-01"}];
  const eq=vi.fn().mockReturnThis(),limit=vi.fn().mockResolvedValue({data:rows,error:null});
  const client={from:vi.fn().mockReturnValue({select:vi.fn().mockReturnValue({eq,limit})})};
  const found=await findPaperDuplicateStudent("schoolA",{firstName:"محمد",lastName:"العابد",birthDate:"2015-01-01"} as never,client as never);
  expect(found).toBe("existing");
  expect(eq).toHaveBeenCalledWith("school_id","schoolA");
  expect(eq).toHaveBeenCalledWith("birth_date","2015-01-01");
 });
 test("truncated duplicate queries fail closed",async()=>{
  const limit=vi.fn().mockResolvedValue({data:Array.from({length:501},()=>({id:"a"})),error:null});
  const query={eq:vi.fn().mockReturnThis(),limit};const client={from:vi.fn().mockReturnValue({select:vi.fn().mockReturnValue(query)})};
  await expect(findPaperDuplicateStudent("A",{firstName:"x",lastName:"y",birthDate:"2015-01-01"} as never,client as never)).rejects.toThrow("duplicate_search_incomplete");
 });
});

describe("tenant idempotency and non-silent conflict handling",()=>{
 test("a PDF digest always maps to the same RFC-style UUID",()=>{
  const x=paperSubmissionIdFromDigest("a".repeat(64));
  expect(x).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  expect(paperSubmissionIdFromDigest("a".repeat(64))).toBe(x);
  expect(()=>paperSubmissionIdFromDigest("not-a-hash")).toThrow();
 });
 test("same submission returns existing student and never inserts another row",async()=>{
  const row={id:"record1",first_name:"محمد",last_name:"العابد",birth_date:"2015-01-01",guardian_email:"guardian@example.org"};
  const q={eq:vi.fn().mockReturnThis(),maybeSingle:vi.fn().mockResolvedValue({data:row,error:null})};
  const client={from:vi.fn().mockReturnValue({select:vi.fn().mockReturnValue(q)})};
  const values={firstName:"محمد",lastName:"العابد",birthDate:"2015-01-01",guardianEmail:"guardian@example.org"};
  expect(await registerPaperStudent("schoolA",values as never,"submission",client as never)).toBe("record1");
  expect(client.from).toHaveBeenCalledTimes(1);
  expect(q.eq).toHaveBeenCalledWith("school_id","schoolA");
  expect(q.eq).toHaveBeenCalledWith("paper_submission_id","submission");
 });
 test("same PDF with changed guardian email is rejected rather than silently linking another guardian",async()=>{
  const row={id:"record1",first_name:"محمد",last_name:"العابد",birth_date:"2015-01-01",guardian_email:"guardian@example.org"};
  const q={eq:vi.fn().mockReturnThis(),maybeSingle:vi.fn().mockResolvedValue({data:row,error:null})};
  const client={from:vi.fn().mockReturnValue({select:vi.fn().mockReturnValue(q)})};
  const values={firstName:"محمد",lastName:"العابد",birthDate:"2015-01-01",guardianEmail:"other@example.org"};
  await expect(registerPaperStudent("schoolA",values as never,"submission",client as never)).rejects.toThrow("paper_submission_conflict");
 });
});
