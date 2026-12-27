import React from "react";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const mocks = vi.hoisted(() => ({
  save: vi.fn(),
  records: vi.fn(),
  location: vi.fn(),
  updateCalls: 0,
  insertCalls: 0,
  recordCount: 1,
  activeRoleCodes: ["teacher"] as string[],
  regularWrite: true,
}));

const existingRecord = {
  id: "record-existing-12345678",
  studentId: "student-1",
  teacherId: "teacher-1",
  recordDate: "2026-07-28",
  sessionType: "new_memorization" as const,
  surahNumber: 1,
  ayahStart: 1,
  ayahEnd: 4,
  rating: 4,
  errorsCount: 1,
  notes: "ملاحظة قائمة",
  nextAssignment: "واجب قائم",
  createdAt: "2026-07-28T09:00:00.000Z",
  updatedAt: "2026-07-28T09:00:00.000Z",
};

vi.mock("wouter", () => ({ useLocation: () => ["/memorization", mocks.location], Link: ({href,children}: {href:string;children:React.ReactNode}) => <a href={href}>{children}</a> }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    school: { id: "school-1", name: "مدرسة الاختبار" },
    user: {id:"profile-teacher"},
    session: { user: { id: "profile-teacher" } },
    membership: { id: "membership-1" },
    roles: [{ id: "role-1", code: mocks.activeRoleCodes[0] }],
    isSchoolAdmin: mocks.activeRoleCodes.includes("school_admin"),
    activeRoleCodes: mocks.activeRoleCodes,
    authorizationLoading: false,
    authorizationError: null,
    signOut: vi.fn().mockResolvedValue({ error: null }),
  }),
}));
vi.mock("@/hooks/useRegularAcademicWriteAccess",()=>({useRegularAcademicWriteAccess:()=>mocks.regularWrite}));
vi.mock("@/lib/memorization-manager-scope", () => ({
  fetchMemorizationManagerScope: vi.fn().mockResolvedValue({ schoolWide: true, branchIds: [] }),
}));
vi.mock("@/lib/memorization", async importOriginal => {
  const actual = await importOriginal<typeof import("@/lib/memorization")>();
  return {
    ...actual,
    fetchMemorizationScope: vi.fn().mockResolvedValue({
      canView: true,
      canManage: true,
      branches: [{ id: "branch-1", name: "الفرع", isMain: true, canManage: true }],
      classes: [{ id: "class-1", branchId: "branch-1", name: "الحلقة", scheduleLabel: null, canManage: true }],
    }),
    fetchMemorizationWorkspace: vi.fn().mockResolvedValue({
      students: [{ id: "student-1", fullName: "طالب الاختبار" }],
      teachers: [{ id: "teacher-1", profileId: "profile-teacher", fullName: "معلم الاختبار" }],
    }),
    fetchStudentMemorizationRecords: (...args: unknown[]) => mocks.records(...args),
    fetchMemorizationAudit: vi.fn().mockResolvedValue([]),
    saveMemorizationRecord: (...args: unknown[]) => mocks.save(...args),
    getTodayInputValue: () => "2026-07-28",
  };
});

import Memorization from "@/pages/Memorization";

describe("memorization edit runtime", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.scrollTo = vi.fn();
    existingRecord.ayahEnd = 4;
    mocks.updateCalls = 0;
    mocks.insertCalls = 0;
    mocks.recordCount = 1;
    mocks.activeRoleCodes=["teacher"];mocks.regularWrite=true;
    mocks.records.mockResolvedValue([existingRecord]);
    mocks.save.mockImplementation(async input => {
      const typed = input as { draft: { recordId: string | null; ayahEnd: number } };
      if (typed.draft.recordId) {
        mocks.updateCalls += 1;
        existingRecord.ayahEnd = typed.draft.ayahEnd;
        return { recordId: typed.draft.recordId, mode: "updated" };
      }
      mocks.insertCalls += 1;
      mocks.recordCount += 1;
      return { recordId: "unexpected-new-record", mode: "created" };
    });
  });

  test("administration without assigned teaching access sees records but cannot edit",async()=>{
    mocks.activeRoleCodes=["school_admin"];mocks.regularWrite=false;
    try {
      render(<Memorization/>);
      expect(await screen.findByText(/ملاحظة قائمة/)).toBeInTheDocument();
      expect(screen.queryByRole("button",{name:"تعديل"})).not.toBeInTheDocument();
      expect(screen.queryByRole("button",{name:"حفظ المتابعة"})).not.toBeInTheDocument();
    } finally {mocks.activeRoleCodes=["teacher"];mocks.regularWrite=true;}
  });
  test("clicking Edit then Save performs one update, no insert, and keeps edit mode", async () => {
    const user = userEvent.setup();
    render(<Memorization />);

    expect(await screen.findByRole("option", { name: "معلم الاختبار" })).toBeInTheDocument();
    expect(screen.queryByText("لا يوجد معلم معيّن للحلقة")).not.toBeInTheDocument();

    const editButton = await screen.findByRole("button", { name: "تعديل" });
    expect(screen.getAllByRole("button", { name: "تعديل" })).toHaveLength(1);
    await user.click(editButton);

    expect(await screen.findByText(/^وضع التعديل ·/)).toHaveTextContent("record-e");
    await new Promise(resolve => setTimeout(resolve, 30));
    expect(screen.getByText(/^وضع التعديل ·/)).toBeInTheDocument();

    const ayahEnd = screen
      .getAllByRole("spinbutton")
      .find(element => (element as HTMLInputElement).value === "4") as HTMLInputElement;
    expect(ayahEnd).toBeDefined();
    fireEvent.change(ayahEnd, { target: { value: "5" } });
    await waitFor(() => expect(ayahEnd).toHaveValue(5));

    const saveButton = screen.getByRole("button", { name: "حفظ التعديل" });
    expect(saveButton).toBeEnabled();
    await user.click(saveButton);

    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
    const savedInput = mocks.save.mock.calls[0][0];
    expect(savedInput.draft.recordId).toBe(existingRecord.id);
    expect(savedInput.draft.ayahEnd).toBe(5);
    expect(mocks.updateCalls).toBe(1);
    expect(mocks.insertCalls).toBe(0);
    expect(mocks.recordCount).toBe(1);
    expect(screen.getByText("تم تحديث سجل المتابعة بنجاح.")).toBeInTheDocument();
    expect(screen.getByText(/^وضع التعديل ·/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "حفظ التعديل" })).toBeDisabled();

    await waitFor(() => {
      expect(screen.getAllByRole("button", { name: "تعديل" })).toHaveLength(1);
      expect(screen.getByText(/إلى 5/)).toBeInTheDocument();
    });
  });
});

import HierarchyClassPicker from "@/components/HierarchyClassPicker";
describe("dedicated teacher sections", () => {
  test("revision defaults to near revision and excludes new memorization records", async () => {
    mocks.records.mockResolvedValue([existingRecord]);
    render(<Memorization section="revision" />);
    expect(await screen.findByRole("heading", {name: "المراجعة"})).toBeInTheDocument();
    const type = await screen.findByRole("combobox", {name: "نوع المراجعة"});
    expect(type).toHaveValue("near_revision");
    expect(type.querySelectorAll("option")).toHaveLength(2);
    expect(screen.queryByRole("button", {name:"تعديل"})).not.toBeInTheDocument();
    expect(screen.queryByRole("tab",{name:"حفظ جماعي"})).not.toBeInTheDocument();
    expect(await screen.findByRole("heading",{name:"برنامج المراجعة المتباعدة"})).toBeInTheDocument();
    expect(screen.queryByRole("heading",{name:"البطاقة القرآنية للطالب"})).not.toBeInTheDocument();
  });
  test("legacy near and distant revision each support a fixed group or individual form", async () => {
    mocks.records.mockResolvedValue([]);
    render(<Memorization section="revision" />);
    await screen.findByRole("combobox", {name:"نوع المراجعة"});
    fireEvent.click(screen.getByRole("button",{name:"جماعي",exact:true}));
    expect(await screen.findByRole("heading",{name:"مراجعة قريبة · جماعي"})).toBeInTheDocument();
    expect(screen.queryByLabelText("نوع متابعة المجموعة")).toBeNull();
    fireEvent.change(screen.getByRole("combobox",{name:"نوع المراجعة"}),{target:{value:"distant_revision"}});
    expect(screen.getByRole("combobox",{name:"نوع المراجعة"})).toHaveValue("distant_revision");
    expect(await screen.findByRole("heading",{name:"تسجيل المراجعة"})).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"جماعي",exact:true}));
    expect(await screen.findByRole("heading",{name:"مراجعة بعيدة · جماعي"})).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"فردي",exact:true}));
    expect(await screen.findByRole("heading",{name:"تسجيل المراجعة"})).toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox",{name:"نوع المراجعة"}),{target:{value:"near_revision"}});
    expect(await screen.findByRole("heading",{name:"مراجعة قريبة · جماعي"})).toBeInTheDocument();
  });
  test.each([["hifz","تسجيل الحفظ الجديد","سجل الحفظ الجديد"],["recitation","تسجيل التسميع الجديد","سجل التسميع الجديد"],["assessment","تسجيل التقييم","سجل التقييمات"]] as const)("isolates %s content", async (section,form,history) => {
    render(<Memorization section={section}/>);
    expect(await screen.findByRole("heading",{name:form})).toBeInTheDocument();
    expect(screen.getByRole("heading",{name:history})).toBeInTheDocument();
    expect(screen.queryByRole("combobox",{name:"نوع الجلسة"})).not.toBeInTheDocument();
    expect(screen.queryByRole("heading",{name:"برنامج المراجعة المتباعدة"})).not.toBeInTheDocument();
    expect(screen.queryByRole("heading",{name:"البطاقة القرآنية للطالب"})).not.toBeInTheDocument();
    expect(screen.queryByRole("heading",{name:"نقاط تحتاج تركيزًا اليوم"})).not.toBeInTheDocument();
    expect(screen.queryByRole("heading",{name:"حفظ جماعي للحلقة"})).not.toBeInTheDocument();
  });
  test("student card contains overview without entry form or review program",async()=>{
    render(<Memorization section="student-card"/>);
    expect(await screen.findByRole("heading",{name:"البطاقة القرآنية للطالب"})).toBeInTheDocument();
    expect(screen.getByRole("heading",{name:"نقاط تحتاج تركيزًا اليوم"})).toBeInTheDocument();
    expect(screen.queryByRole("heading",{name:"برنامج المراجعة المتباعدة"})).not.toBeInTheDocument();
    expect(screen.queryByRole("button",{name:"حفظ المتابعة"})).not.toBeInTheDocument();
  });
  test("group has its own entry view", async () => {
    render(<Memorization section="group" />);
    expect(await screen.findByRole("heading",{name:"حفظ جماعي للحلقة"})).toBeInTheDocument();
    expect(screen.queryByRole("combobox",{name:"نوع الجلسة"})).not.toBeInTheDocument();
  });
  test("hierarchy picker exposes only allowed classes and changes category/schedule", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const classes = [
      {id:"a",name:"الحلقة أ",scheduleLabel:null,hierarchy:{categoryId:"school",categoryName:"المتمدرسون",duwamId:"evening",duwamName:"المساء"}},
      {id:"b",name:"الحلقة ب",scheduleLabel:null,hierarchy:{categoryId:"school",categoryName:"المتمدرسون",duwamId:"morning",duwamName:"الصباح"}},
      {id:"c",name:"الحلقة ج",scheduleLabel:null,hierarchy:{categoryId:"adult",categoryName:"الكبار",duwamId:"night",duwamName:"الليل"}},
    ];
    const {rerender}=render(<HierarchyClassPicker classes={classes} value="a" onChange={onChange}/>);
    expect(screen.queryByRole("option",{name:"الحلقة ب"})).not.toBeInTheDocument();
    await user.selectOptions(screen.getByRole("combobox",{name:"الدوام"}),"morning");
    expect(onChange).toHaveBeenLastCalledWith("b");
    rerender(<HierarchyClassPicker classes={classes} value="b" onChange={onChange}/>);
    await user.selectOptions(screen.getByRole("combobox",{name:"الفئة"}),"adult");
    expect(onChange).toHaveBeenLastCalledWith("c");
  });
});

import TeacherSessionReturn from "@/components/TeacherSessionReturn";
describe("teacher session return authorization", () => {
  test("does not show an administrator a teacher-only link", () => {
    mocks.activeRoleCodes = ["school_admin"];
    render(<TeacherSessionReturn branchId="branch-1" classId="class-1" date="2026-07-28" disabled={false}/>);
    expect(screen.queryByRole("link",{name:"العودة إلى مركز الحصة"})).not.toBeInTheDocument();
  });
  test("preserves scoped destination and hides link while changes are unsaved", () => {
    mocks.activeRoleCodes = ["teacher"];
    try {
      const {rerender}=render(<TeacherSessionReturn branchId="branch-1" classId="class-1" date="2026-07-28" disabled={false}/>);
      expect(screen.getByRole("link",{name:"العودة إلى مركز الحصة"})).toHaveAttribute("href","/attendance/session?session=1&branchId=branch-1&classId=class-1&date=2026-07-28");
      rerender(<TeacherSessionReturn branchId="branch-1" classId="class-1" date="2026-07-28" disabled={true}/>);
      expect(screen.queryByRole("link",{name:"العودة إلى مركز الحصة"})).not.toBeInTheDocument();
    } finally { mocks.activeRoleCodes = ["school_admin"]; }
  });
});

describe("class activity configuration",()=>{
 let restore:()=>void;
 beforeEach(async()=>{
   const lib=await import("@/lib/memorization");
   const scope=vi.mocked(lib.fetchMemorizationScope);
   const original=scope.getMockImplementation()!;
   restore=()=>{scope.mockImplementation(original)};
 });
 afterEach(()=>restore());
 const setup=async (group:boolean)=>{
  const lib=await import("@/lib/memorization");
  mocks.regularWrite=true;mocks.activeRoleCodes=["teacher"];mocks.records.mockResolvedValue([]);
  vi.mocked(lib.fetchMemorizationScope).mockResolvedValue({
   canView:true,canManage:true,branches:[{id:"branch-1",name:"الفرع",isMain:true,canManage:true}],
   classes:[{id:"class-1",branchId:"branch-1",name:"الحلقة",scheduleLabel:null,canManage:true,
    studyModes:{new_hifz:group?"group":"individual",new_memorization:"individual",near_revision:"individual",distant_revision:"group"}}]
  });
 };
 test("hifz opens the assigned group directly while recitation stays student-specific",async()=>{
   await setup(true);
   const view=render(<Memorization section="hifz"/>);
   expect(await screen.findByLabelText("السورة المشتركة")).toBeInTheDocument();
   expect(screen.queryByLabelText("نوع متابعة المجموعة")).not.toBeInTheDocument();
   expect(screen.queryByRole("heading",{name:"تسجيل الحفظ الجديد"})).toBeNull();
   expect(screen.getByRole("button",{name:/المستدرك/})).toBeInTheDocument();
   view.unmount();
   await setup(true);
   render(<Memorization section="recitation"/>);
   expect(await screen.findByRole("heading",{name:"تسجيل التسميع الجديد"})).toBeInTheDocument();
   expect(screen.queryByLabelText("السورة المشتركة")).toBeNull();
 });
 test("near and distant revision have distinct modes and results",async()=>{
   await setup(true);
   render(<Memorization section="revision"/>);
   expect(await screen.findByRole("heading",{name:"تسجيل المراجعة"})).toBeInTheDocument();
   fireEvent.click(screen.getByRole("button",{name:/بعيدة.*جماعي/}));
   expect(await screen.findByLabelText("السورة المشتركة")).toBeInTheDocument();
   expect(screen.getByRole("option",{name:"راجع"})).toBeInTheDocument();
   expect(screen.queryByRole("option",{name:"استظهر"})).toBeNull();
   fireEvent.click(screen.getByRole("button",{name:/قريبة.*فردي/}));
   expect(await screen.findByRole("heading",{name:"تسجيل المراجعة"})).toBeInTheDocument();
 });
 test("the group shortcut offers only group activities for a configured class",async()=>{
   await setup(false);
   render(<Memorization section="group"/>);
   expect(await screen.findByLabelText("السورة المشتركة")).toBeInTheDocument();
   expect(screen.queryByLabelText("نوع متابعة المجموعة")).toBeNull();
   expect(screen.getByRole("button",{name:/بعيدة.*جماعي/})).toBeInTheDocument();
   expect(screen.queryByRole("button",{name:/قريبة/})).toBeNull();
 });
});
