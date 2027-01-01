import { beforeEach, describe, expect, test, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import SmartPaperRegistration from "@/pages/SmartPaperRegistration";
import { fetchDocumentsAccess, hasArchivedRegistration, uploadDocument } from "@/lib/documents";
import { inviteGuardian } from "@/lib/guardians";
import { registerPaperStudent } from "@/lib/smart-paper-registration";
const {branchDocumentsRights,renderPage,closeBatch,openBatch}=vi.hoisted(()=>({branchDocumentsRights:vi.fn(),renderPage:vi.fn(),closeBatch:vi.fn(),openBatch:vi.fn()}));
const {readPage, wizard}=vi.hoisted(()=>({readPage:vi.fn(),wizard:vi.fn()}));
vi.mock("@/lib/paper-local-scan", async original => ({
 ...await original<typeof import("@/lib/paper-local-scan")>(), openPaperBatch:openBatch
}));
vi.mock("@/lib/registration-reader",async original=>({
 ...await original<typeof import("@/lib/registration-reader")>(), readRegistrationPage:readPage
}));
vi.mock("@/lib/supabase",()=>({getSupabaseClient:()=>({rpc:branchDocumentsRights})}));

vi.mock("wouter",()=>({useLocation:()=>["/students/smart-registration",vi.fn()]}));
vi.mock("@/contexts/AuthContext",()=>({useAuth:()=>({school:{id:"s1",name:"مدرسة الاختبار",logo_path:null}})}));
vi.mock("@/contexts/LocaleContext",()=>({useLocale:()=>({locale:"ar",direction:"rtl"})}));
vi.mock("@/lib/institution-settings",()=>({getInstitutionLogoUrl:()=>null}));
vi.mock("@/lib/documents",()=>({
 fetchDocumentsAccess:vi.fn(),hasArchivedRegistration:vi.fn(),uploadDocument:vi.fn()
}));
vi.mock("@/lib/guardians",()=>({
 inviteGuardian:vi.fn(),guardianInviteErrorMessage:()=> "تعذر الإرسال",
 GuardianInviteError:class GuardianInviteError extends Error{constructor(public code:string){super(code);}}
}));
vi.mock("@/lib/smart-paper-registration",async importOriginal=>{
 const original=await importOriginal<typeof import("@/lib/smart-paper-registration")>();
 return {...original,
  isSmartPaperPdf:vi.fn().mockResolvedValue(true),
  paperPdfDigest:vi.fn().mockResolvedValue("a".repeat(64)),
  registerPaperStudent:vi.fn().mockResolvedValue("student1"),
 };
});
vi.mock("@/pages/AddStudentForm",()=>({
 default:({beforeCreate,createStudent,onSaved,initialPaperValues}:{
  initialPaperValues:unknown;
  beforeCreate:(v:unknown)=>Promise<boolean>;createStudent:(v:unknown)=>Promise<string>;onSaved:(id:string,v:unknown)=>void
 })=>{wizard(initialPaperValues);return <button onClick={()=>{
  const values={
   branchId:"b1",classId:"",firstName:"محمد",lastName:"العابد",birthDate:"2015-01-01",gender:"male",
   guardianName:"ولي الاختبار",guardianRelation:"father",guardianPhone:"0550000000",
   guardianEmail:"guardian@example.org",startDate:"2026-12-07",
  };
  void (async()=>{if(await beforeCreate(values))onSaved(await createStudent(values),values)})();
 }}>محاكاة حفظ التلميذ</button>;}
}));

beforeEach(()=>{
 vi.clearAllMocks();
 readPage.mockResolvedValue({mode:"handwriting",kind:"smart",photo:null,candidates:[]});
 renderPage.mockImplementation(async(page:number)=>({page,total:2,digest:(page===1?"a":"b").repeat(64),image:new Blob(["image"]),pdf:new File(["isolated-"+page],"registration-page-"+page+".pdf",{type:"application/pdf"}),width:1200,height:1700}));
 closeBatch.mockResolvedValue(undefined);
 openBatch.mockResolvedValue({total:2,render:renderPage,close:closeBatch,digestForPage:async(page:number)=>(page===1?"a":"b").repeat(64)});
 vi.stubGlobal("crypto",{randomUUID:()=> "11111111-1111-4111-8111-111111111111"});
 vi.mocked(fetchDocumentsAccess).mockResolvedValue({canManage:true,canView:true});
 branchDocumentsRights.mockResolvedValue({data:true,error:null});
 vi.mocked(hasArchivedRegistration).mockResolvedValue(false);
 vi.mocked(uploadDocument).mockResolvedValue("document1");
 vi.mocked(inviteGuardian).mockResolvedValue();
 vi.mocked(registerPaperStudent).mockResolvedValue("student1");
 Object.defineProperty(URL,"createObjectURL",{configurable:true,value:vi.fn().mockReturnValue("blob:paper-test")});
 Object.defineProperty(URL,"revokeObjectURL",{configurable:true,value:vi.fn()});
 Object.defineProperty(window,"print",{configurable:true,value:vi.fn()});
});
async function choosePdfAndConfirm(){
 const input=screen.getByLabelText("اختيار صورة أو PDF") as HTMLInputElement;
 fireEvent.change(input,{target:{files:[new File(["%PDF-1.7\n%%EOF"],"test.pdf",{type:"application/pdf"})]}});
 await waitFor(()=>expect(screen.getByText("أؤكد أن الصفحة المحددة تخص تلميذًا واحدًا، وأنني راجعت معلوماته وصورته.")).toBeInTheDocument());
 await waitFor(()=>expect(screen.getByRole("checkbox",{name:/أؤكد أن الصفحة/})).toBeEnabled());
 fireEvent.click(screen.getByLabelText("أؤكد أن الصفحة المحددة تخص تلميذًا واحدًا، وأنني راجعت معلوماته وصورته."));
}
describe("reviewed paper enrollment UI",()=>{
 test("file is local until explicit staff completion, then archive, then confirmed invitation",async()=>{
  render(<SmartPaperRegistration/>);
  expect(screen.queryByText("محاكاة حفظ التلميذ")).not.toBeInTheDocument();
  expect(uploadDocument).not.toHaveBeenCalled();
  await choosePdfAndConfirm();
  fireEvent.click(screen.getByText("محاكاة حفظ التلميذ"));
  await waitFor(()=>expect(screen.getByText("تم تسجيل التلميذ")).toBeInTheDocument());
  expect(registerPaperStudent).toHaveBeenCalledTimes(1);
  expect(uploadDocument).toHaveBeenCalledTimes(1);
  expect(inviteGuardian).not.toHaveBeenCalled();
  const send=screen.getByRole("button",{name:"إرسال الدعوة"});
  expect(send).toBeDisabled();
  fireEvent.change(screen.getByLabelText("أعد كتابة البريد للتأكيد"),{target:{value:"guardian@example.org"}});
  fireEvent.click(screen.getByLabelText("تحققت من البريد، وأوافق على إرسال دعوة التفعيل إلى هذا العنوان."));
  await waitFor(()=>expect(send).toBeEnabled());
  fireEvent.click(send);
  await waitFor(()=>expect(inviteGuardian).toHaveBeenCalledTimes(1));
  expect(vi.mocked(inviteGuardian).mock.calls[0][0]).toMatchObject({
   schoolId:"s1",studentId:"student1",email:"guardian@example.org",relationshipType:"father",
  });
 });
 test("batch archives only the isolated current page and permits a separately reviewed next page",async()=>{
  render(<SmartPaperRegistration/>);
  await choosePdfAndConfirm();
  fireEvent.click(screen.getByText("محاكاة حفظ التلميذ"));
  await waitFor(()=>expect(screen.getByText(/حُفظت الاستمارة داخل وثائق التلميذ الخاصة/)).toBeInTheDocument());
  expect(vi.mocked(uploadDocument).mock.calls[0][0].file.name).toBe("registration-page-1.pdf");
  fireEvent.click(screen.getByRole("button",{name:"متابعة الصفحة التالية"}));
  await waitFor(()=>expect(screen.getByLabelText("اختيار الصفحة")).toHaveValue("2"));
  expect(screen.queryByText("محاكاة حفظ التلميذ")).not.toBeInTheDocument();
  expect(registerPaperStudent).toHaveBeenCalledTimes(1);
  await waitFor(()=>expect(screen.getByRole("checkbox",{name:/أؤكد أن الصفحة/})).toBeEnabled());
 fireEvent.click(screen.getByLabelText("أؤكد أن الصفحة المحددة تخص تلميذًا واحدًا، وأنني راجعت معلوماته وصورته."));
  fireEvent.click(screen.getByText("محاكاة حفظ التلميذ"));
  await waitFor(()=>expect(uploadDocument).toHaveBeenCalledTimes(2));
  expect(vi.mocked(uploadDocument).mock.calls[1][0].file.name).toBe("registration-page-2.pdf");
  expect(vi.mocked(registerPaperStudent).mock.calls[0][2]).not.toBe(vi.mocked(registerPaperStudent).mock.calls[1][2]);
  expect(inviteGuardian).not.toHaveBeenCalled();
 });
 test("a blank first page cannot register and does not block the next page",async()=>{
  renderPage.mockImplementation(async(page:number)=>({page,total:2,digest:(page===1?"a":"b").repeat(64),image:new Blob(["image"]),pdf:new File(["isolated-"+page],"registration-page-"+page+".pdf",{type:"application/pdf"}),width:1200,height:1700,blank:page===1}));
  render(<SmartPaperRegistration/>);
  fireEvent.change(screen.getByLabelText("اختيار صورة أو PDF"),{target:{files:[new File(["%PDF-1.7\n%%EOF"],"test.pdf",{type:"application/pdf"})]}});
  await waitFor(()=>expect(screen.getByText("الصفحة تبدو فارغة. لا يمكن تسجيلها؛ انتقل إلى صفحة أخرى.")).toBeInTheDocument());
  expect(screen.queryByText("محاكاة حفظ التلميذ")).not.toBeInTheDocument();
  expect(registerPaperStudent).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"متابعة الصفحة التالية"}));
  await waitFor(()=>expect(screen.getByLabelText("اختيار الصفحة")).toHaveValue("2"));
  expect(screen.getByLabelText("أؤكد أن الصفحة المحددة تخص تلميذًا واحدًا، وأنني راجعت معلوماته وصورته.")).toBeInTheDocument();
  expect(uploadDocument).not.toHaveBeenCalled();
 });
 test("archiving failure never repeats creation and can retry archive only",async()=>{
  vi.mocked(uploadDocument).mockRejectedValueOnce(new Error("network")).mockResolvedValue("doc1");
  render(<SmartPaperRegistration/>);
  await choosePdfAndConfirm();
  fireEvent.click(screen.getByText("محاكاة حفظ التلميذ"));
  await waitFor(()=>expect(screen.getByText("إعادة محاولة الأرشفة")).toBeInTheDocument());
  expect(registerPaperStudent).toHaveBeenCalledTimes(1);
  expect(inviteGuardian).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("إعادة محاولة الأرشفة"));
  await waitFor(()=>expect(screen.getByText(/حُفظت الاستمارة داخل وثائق التلميذ الخاصة/)).toBeInTheDocument());
  expect(registerPaperStudent).toHaveBeenCalledTimes(1);
  expect(uploadDocument).toHaveBeenCalledTimes(2);
 });
 test("a manager authorized in another branch cannot register without archive permission in the chosen branch",async()=>{
  branchDocumentsRights.mockResolvedValue({data:false,error:null});
  render(<SmartPaperRegistration/>);
  await choosePdfAndConfirm();
  fireEvent.click(screen.getByText("محاكاة حفظ التلميذ"));
  await waitFor(()=>expect(screen.getByRole("alert")).toHaveTextContent("لا توجد صلاحية لأرشفة وثيقة الطالب"));
  expect(registerPaperStudent).not.toHaveBeenCalled();
  expect(branchDocumentsRights).toHaveBeenCalledWith("has_branch_permission",{
   target_school_id:"s1",target_branch_id:"b1",target_permission_code:"documents.manage",
  });
 });
 test("staff cannot submit if PDF archive permissions are denied",async()=>{
  vi.mocked(fetchDocumentsAccess).mockResolvedValue({canManage:false,canView:false});
  render(<SmartPaperRegistration/>);
  await choosePdfAndConfirm();
  fireEvent.click(screen.getByText("محاكاة حفظ التلميذ"));
  await waitFor(()=>expect(screen.getByRole("alert")).toHaveTextContent("لا توجد صلاحية لأرشفة وثيقة الطالب"));
  expect(registerPaperStudent).not.toHaveBeenCalled();
  expect(uploadDocument).not.toHaveBeenCalled();
 });
});

describe("automatic handwriting and review", () => {
 const scan = (firstName:string) => ({
   kind:"smart",mode:"handwriting",photo:null,
   candidates:[["firstName",firstName],["lastName","مظفر"],["guardianName","الاسم"],["guardianPhone","٠٥٥١٢٣٤٥٦٧"],
     ["birthDate","03/02/2014"],["guardianRelation","الأب"],["guardianEmail",""]].map(([field,text])=>({
       field, text, hasInk:!!text, confidence:98, region:{x:.5,y:.18,width:.3,height:.04}
     }))
 });
 const upload=()=>fireEvent.change(screen.getByLabelText("اختيار صورة أو PDF"),{
   target:{files:[new File(["%PDF-1.7\n%%EOF"],"test.pdf",{type:"application/pdf"})]}
 });
 test("reads once on upload, transfers the whole draft, protects corrections and clears rejected text",async()=>{
   readPage.mockResolvedValueOnce(scan("نوح")).mockResolvedValueOnce(scan("عمر"));
   render(<SmartPaperRegistration/>);
   upload();
   await screen.findByDisplayValue("نوح");
   expect(openBatch).toHaveBeenCalledWith(expect.any(File),{registrationInk:true});
   expect(readPage).toHaveBeenCalledTimes(1);
   expect(screen.queryByText("الحقل المراد استخراجه")).not.toBeInTheDocument();
   expect(screen.queryByText("اعتماد الحقل")).not.toBeInTheDocument();
   expect(screen.getByLabelText("اسم ولي الأمر")).toHaveValue("");
   expect(screen.queryByLabelText("بريد ولي الأمر")).not.toBeInTheDocument();
   fireEvent.change(screen.getByLabelText("الاسم"),{target:{value:"علي"}});
   fireEvent.change(screen.getByLabelText("اللقب"),{target:{value:""}});
   fireEvent.click(screen.getByRole("button",{name:"إعادة القراءة"}));
   expect(await screen.findByDisplayValue("علي")).toBeInTheDocument();
   expect(screen.getByLabelText("اللقب")).toHaveValue("");
   expect(wizard).not.toHaveBeenCalled();
   fireEvent.click(screen.getByRole("checkbox",{name:/أؤكد أن الصفحة/}));
   expect(wizard).toHaveBeenCalledWith({firstName:"علي",lastName:"",birthDate:"2014-02-03",
     guardianPhone:"0551234567",guardianRelation:"father"});
   expect(registerPaperStudent).not.toHaveBeenCalled();
   expect(uploadDocument).not.toHaveBeenCalled();
   expect(inviteGuardian).not.toHaveBeenCalled();
 });
 test("highlights a less certain spelling and removes the warning on correction",async()=>{
   const result=scan("عفيق");
   result.candidates[0].confidence=93;
   readPage.mockResolvedValueOnce(result);
   render(<SmartPaperRegistration/>);
   upload();
   await screen.findByDisplayValue("عفيق");
   expect(screen.getByText("راجع التهجئة")).toBeInTheDocument();
   fireEvent.change(screen.getByLabelText("الاسم"),{target:{value:"عفيف"}});
   expect(screen.queryByText("راجع التهجئة")).not.toBeInTheDocument();
   fireEvent.click(screen.getByRole("checkbox",{name:/أؤكد أن الصفحة/}));
   expect(wizard).toHaveBeenCalledWith(expect.objectContaining({firstName:"عفيف"}));
 });
 test("shows readings progressively and clears a cancelled page before manual review",async()=>{
   let finish!:(result:unknown)=>void;
   readPage.mockImplementationOnce((_image,_mode,progress)=>new Promise(resolve=>{
     progress(1,12,scan("أنس").candidates.slice(0,1));
     finish=resolve;
   }));
   render(<SmartPaperRegistration/>);
   upload();
   expect(await screen.findByDisplayValue("أنس")).toBeDisabled();
   expect(screen.getByRole("checkbox",{name:/أؤكد أن الصفحة/})).toBeDisabled();
   fireEvent.click(screen.getByRole("button",{name:"إيقاف القراءة"}));
   await act(async()=>finish(scan("أنس")));
   expect(screen.queryByDisplayValue("أنس")).not.toBeInTheDocument();
   fireEvent.click(screen.getByRole("checkbox",{name:/أؤكد أن الصفحة/}));
   expect(wizard).toHaveBeenCalledWith({});
 });
 test("a stopped retry only keeps visible corrections and rejects a late OCR result",async()=>{
   let finish!:(result:unknown)=>void;
   readPage.mockResolvedValueOnce(scan("نوح")).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
   render(<SmartPaperRegistration/>);
   upload();
   await screen.findByDisplayValue("نوح");
   fireEvent.change(screen.getByLabelText("الاسم"),{target:{value:"هشام"}});
   fireEvent.click(screen.getByRole("button",{name:"إعادة القراءة"}));
   fireEvent.click(await screen.findByRole("button",{name:"إيقاف القراءة"}));
   await act(async()=>finish(scan("خالد")));
   expect(screen.getByLabelText("الاسم")).toHaveValue("هشام");
   expect(screen.queryByLabelText("اللقب")).not.toBeInTheDocument();
   fireEvent.click(screen.getByRole("checkbox",{name:/أؤكد أن الصفحة/}));
   expect(wizard).toHaveBeenCalledWith({firstName:"هشام"});
 });
 test("switching pages aborts a slow model and never transfers a stale student's name",async()=>{
   let finish!:(result:unknown)=>void;
   readPage.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;})).mockResolvedValueOnce(scan("خالد"));
   render(<SmartPaperRegistration/>);
   upload();
   await screen.findByRole("button",{name:"إيقاف القراءة"});
   expect(screen.getByRole("checkbox",{name:/أؤكد أن الصفحة/})).toBeDisabled();
   const signal=readPage.mock.calls[0][3] as AbortSignal;
   fireEvent.change(screen.getByLabelText("اختيار الصفحة"),{target:{value:"2"}});
   await screen.findByDisplayValue("خالد");
   expect(signal.aborted).toBe(true);
   await act(async()=>finish(scan("نوح")));
   expect(screen.queryByDisplayValue("نوح")).not.toBeInTheDocument();
   expect(screen.getByLabelText("الاسم")).toHaveValue("خالد");
 });
 test("an unknown form keeps manual enrollment available without inventing data",async()=>{
   readPage.mockRejectedValueOnce(Error("registration_layout_unknown"));
   render(<SmartPaperRegistration/>);
   upload();
   await screen.findByText(/لم أتعرّف على ترتيب السطور/);
   fireEvent.click(screen.getByRole("checkbox",{name:/أؤكد أن الصفحة/}));
   expect(wizard).toHaveBeenCalledWith({});
   expect(registerPaperStudent).not.toHaveBeenCalled();
 });
});
