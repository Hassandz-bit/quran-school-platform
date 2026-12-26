import React from "react";
import "@testing-library/jest-dom/vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
const mocks=vi.hoisted(()=>({candidates:vi.fn(),records:vi.fn(),save:vi.fn(),rpc:vi.fn()}));
vi.mock("@/contexts/LocaleContext",()=>({useLocale:()=>({locale:"ar",direction:"rtl"})}));
vi.mock("@/lib/supabase",()=>({getSupabaseClient:()=>({rpc:mocks.rpc})}));
vi.mock("@/lib/staff-attendance",()=>({fetchStaffAttendanceCandidates:mocks.candidates,fetchStaffAttendanceRecords:mocks.records,saveStaffAttendance:mocks.save}));
import StaffAttendanceBatch from "@/components/StaffAttendanceBatch";
const date="2026-12-26";
const candidates=[{payeeKind:"employee",teacherId:null,employeeId:"e1",branchId:"b",fullName:"سالم",jobLabel:"الحارس",payUnit:"day",expectedUnitsPerWeek:5},{payeeKind:"employee",teacherId:null,employeeId:"e2",branchId:"b",fullName:"أمين",jobLabel:"الحارس",payUnit:"day",expectedUnitsPerWeek:5}];
const existing={id:"r1",date,payeeKind:"employee",teacherId:null,employeeId:"e1",fullName:"سالم",unitKind:"day",units:1,status:"present",sessionLabel:null,note:null};
const mount=()=>render(<StaffAttendanceBatch schoolId="s" branchId="b" date={date} parentBusy={false} onSaved={vi.fn().mockResolvedValue(undefined)} onBusyChange={vi.fn()}/>);
beforeEach(()=>{vi.resetAllMocks();mocks.candidates.mockResolvedValue(candidates);mocks.records.mockResolvedValue([]);mocks.rpc.mockResolvedValue({data:[],error:null});mocks.save.mockResolvedValue("record");});
test("group mark is explicit, saves both selected employees once and preserves selected scope",async()=>{
 const user=userEvent.setup();mount();
 await screen.findByText("الحارس");expect(screen.getByRole("button",{name:/حفظ السجلات المحددة/})).toBeDisabled();
 await user.click(screen.getByRole("button",{name:"تحديد غير المسجلين حاضرين"}));
 expect(screen.getByRole("button",{name:/حفظ السجلات المحددة/})).toBeEnabled();
 await user.click(screen.getByRole("button",{name:/حفظ السجلات المحددة/}));
 await waitFor(()=>expect(mocks.save).toHaveBeenCalledTimes(2));
 expect(mocks.save.mock.calls[0][0]).toMatchObject({schoolId:"s",branchId:"b",date,status:"present",units:1});
 await waitFor(()=>expect(screen.getAllByText("مسجل مسبقًا")).toHaveLength(2));
});
test("records already saved before submit are not written again",async()=>{
 const user=userEvent.setup();mocks.records.mockResolvedValueOnce([]).mockResolvedValue([existing]);mount();
 await screen.findByText("الحارس");await user.click(screen.getByRole("button",{name:"تحديد غير المسجلين حاضرين"}));
 await user.click(screen.getByRole("button",{name:/حفظ السجلات المحددة/}));
 await waitFor(()=>expect(mocks.save).toHaveBeenCalledTimes(1));
 expect(mocks.save.mock.calls[0][0].candidate.employeeId).toBe("e2");
});
test("partial error rechecks exact day before allowing retry and does not repeat confirmed row",async()=>{
 const user=userEvent.setup();mocks.records.mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValue([existing]);mocks.save.mockResolvedValueOnce("record").mockRejectedValueOnce(Error("network"));mount();
 await screen.findByText("الحارس");await user.click(screen.getByRole("button",{name:"تحديد غير المسجلين حاضرين"}));await user.click(screen.getByRole("button",{name:/حفظ السجلات المحددة/}));
 await screen.findByText(/توقف الحفظ/);await waitFor(()=>expect(screen.getByRole("button",{name:/حفظ السجلات المحددة/})).toBeEnabled());
 mocks.save.mockResolvedValue("record2");await user.click(screen.getByRole("button",{name:/حفظ السجلات المحددة/}));await waitFor(()=>expect(mocks.save).toHaveBeenCalledTimes(3));
 expect(mocks.save.mock.calls[2][0].candidate.employeeId).toBe("e2");
});

test("all jobs remain visible but non-unique pay units are excluded from bulk save",async()=>{
 const user=userEvent.setup();mocks.candidates.mockResolvedValue([...candidates,{...candidates[0],employeeId:"e3",fullName:"عامل بالساعات",payUnit:"hour"}]);mount();
 await screen.findByText("عامل بالساعات");expect(screen.getByText(/هذا النوع من الوحدات يُسجل فرديًا/)).toBeInTheDocument();
 await user.click(screen.getByRole("button",{name:"تحديد غير المسجلين حاضرين"}));
 await user.click(screen.getByRole("button",{name:/حفظ السجلات المحددة/}));
 await waitFor(()=>expect(mocks.save).toHaveBeenCalledTimes(2));
 expect(mocks.save.mock.calls.map(c=>c[0].candidate.employeeId)).toEqual(["e1","e2"]);
});
