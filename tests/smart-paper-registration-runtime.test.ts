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

function completePaperValues(overrides: Record<string,unknown> = {}) {
 return {
  branchId:"branchA",classId:"",firstName:"محمد",lastName:"العابد",birthDate:"2015-01-01",
  gender:"male",nationalId:"",phone:"",email:"",address:"",previousSchool:"",
  educationLevel:"",educationYear:"",guardianName:"ولي الاختبار",
  guardianRelation:"father",guardianPhone:"0550000000",guardianEmail:"guardian@example.org",
  guardianJob:"",startDate:"2026-12-07",birthCertificateProvided:false,
  photosProvided:false,medicalReportProvided:false,previousCertificateProvided:false,
  ...overrides,
 };
}

describe("tenant idempotency and non-silent conflict handling",()=>{
 test("a PDF digest always maps to the same RFC-style UUID",()=>{
  const x=paperSubmissionIdFromDigest("a".repeat(64));
  expect(x).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  expect(paperSubmissionIdFromDigest("a".repeat(64))).toBe(x);
  expect(()=>paperSubmissionIdFromDigest("not-a-hash")).toThrow();
 });
 test("registration invokes the atomic school/branch-scoped RPC, not client INSERT",async()=>{
  const client={rpc:vi.fn().mockResolvedValue({data:"record1",error:null})};
  const values=completePaperValues();
  const result=await registerPaperStudent("schoolA",values as never,"11111111-1111-4111-8111-111111111111",client as never);
  expect(result).toBe("record1");
  expect(client.rpc).toHaveBeenCalledTimes(1);
  expect(client.rpc).toHaveBeenCalledWith("register_paper_student",expect.objectContaining({
   target_school_id:"schoolA",target_branch_id:"branchA",
   target_submission_id:"11111111-1111-4111-8111-111111111111",
   target_student:expect.objectContaining({first_name:"محمد",last_name:"العابد",guardian_email:"guardian@example.org"}),
  }));
 });
 test("server-rejected conflicting reused paper token never creates a new student",async()=>{
  const client={rpc:vi.fn().mockResolvedValue({data:null,error:{code:"23505",message:"paper_submission_conflict"}})};
  const values=completePaperValues();
  await expect(registerPaperStudent("schoolA",values as never,"token",client as never))
    .rejects.toMatchObject({message:"paper_submission_conflict"});
  expect(client.rpc).toHaveBeenCalledTimes(1);
 });
 test("duplicate error looks up only an authorized student to surface an existing-record link",async()=>{
  const q={eq:vi.fn().mockReturnThis(),limit:vi.fn().mockResolvedValue({data:[{id:"existing",first_name:"محمد",last_name:"العابد"}],error:null})};
  const client={rpc:vi.fn().mockResolvedValue({data:null,error:{code:"23505",message:"paper_student_duplicate"}}),
    from:vi.fn().mockReturnValue({select:vi.fn().mockReturnValue(q)})};
  const values={branchId:"branchA",firstName:"محمد",lastName:"العابد",birthDate:"2015-01-01"};
  await expect(registerPaperStudent("schoolA",values as never,"token",client as never))
    .rejects.toMatchObject({studentId:"existing"});
  expect(q.eq).toHaveBeenCalledWith("school_id","schoolA");
 });

});
