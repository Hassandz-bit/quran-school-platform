import React from "react";
import "@testing-library/jest-dom/vitest";
import {render,screen,waitFor,fireEvent} from "@testing-library/react";
import {beforeEach,expect,test,vi} from "vitest";
const mocks=vi.hoisted(()=>({grants:vi.fn(),scope:vi.fn(),available:true}));
vi.mock("@/contexts/AuthContext",()=>({useAuth:()=>({user:{id:"teacher"},school:{id:"school"},activeRoleCodes:["teacher"],authorizationLoading:false,authorizationError:null})}));
vi.mock("@/contexts/LocaleContext",()=>({useLocale:()=>({locale:"ar",direction:"rtl"})}));
vi.mock("@/contexts/WebWork",()=>({usePageWork:()=>({get:()=>null,put:()=>{}})}));
vi.mock("@/hooks/useAcademicLifecycleAvailability",()=>({useAcademicLifecycleAvailability:()=>mocks.available}));
vi.mock("@/lib/academic-substitution",()=>({listMySubstitutions:mocks.grants}));
vi.mock("@/lib/attendance",()=>({fetchAttendanceScope:mocks.scope,getTodayInputValue:()=>"2026-12-26"}));
vi.mock("@/lib/memorization",()=>({fetchMemorizationScope:mocks.scope}));
vi.mock("@/lib/attendance-offline",()=>({getOfflineAttendanceScope:async()=>null}));
vi.mock("@/lib/teacher-offline",()=>({getTeacherMemorizationScope:async()=>null}));
vi.mock("wouter",()=>({Link:({href,children}:{href:string;children:React.ReactNode})=><a href={href}>{children}</a>}));
import TeacherSession from "@/pages/TeacherSession";
const scope={classes:[{id:"normal",branchId:"b",name:"الحلقة الأصلية",scheduleLabel:null,canManage:true}],branches:[{id:"b",name:"الفرع"}]};
const grant={id:"g",classId:"other",branchId:"b",className:"حلقة الهدى",sessionDate:"2026-12-26",startsAt:"2026-12-26T09:00:00Z",endsAt:"2026-12-26T10:00:00Z",active:true,allowAttendance:true,allowMemorization:false};
beforeEach(()=>{vi.resetAllMocks();mocks.available=true;mocks.scope.mockResolvedValue(scope);mocks.grants.mockResolvedValue([grant]);});
test("select an assigned class in the ordinary class picker without broadening standard academic routes",async()=>{
 render(<TeacherSession/>);expect(await screen.findByRole("option",{name:"حلقات الاستخلاف"})).toBeInTheDocument();
 fireEvent.change(screen.getByRole("combobox",{name:"الفئة"}),{target:{value:"substitution"}});
 expect(await screen.findByRole("link",{name:"فتح الحصة المستخلفة"})).toHaveAttribute("href","/academic-substitutions?grantId=g");
 expect(screen.queryByRole("link",{name:"فتح الوحدة"})).not.toBeInTheDocument();
});
test("inactive grant is visible but never opens the substitute session",async()=>{
 mocks.grants.mockResolvedValue([{...grant,active:false}]);render(<TeacherSession/>);
 await screen.findByRole("option",{name:"حلقات الاستخلاف"});fireEvent.change(screen.getByRole("combobox",{name:"الفئة"}),{target:{value:"substitution"}});
 expect(await screen.findByText("صلاحية الاستخلاف غير نشطة حاليًا.")).toBeInTheDocument();
 expect(screen.queryByRole("link",{name:"فتح الحصة المستخلفة"})).not.toBeInTheDocument();
});

test("a teacher with no classes today can select a date with a substitute assignment",async()=>{
 mocks.scope.mockResolvedValue({classes:[],branches:[]});mocks.grants.mockResolvedValue([{...grant,sessionDate:"2026-12-27"}]);
 render(<TeacherSession/>);await screen.findByText("لا توجد حلقات متاحة للتسجيل ضمن النطاق المحمّل.");
 fireEvent.change(screen.getByLabelText("التاريخ"),{target:{value:"2026-12-27"}});
 expect(await screen.findByRole("link",{name:"فتح الحصة المستخلفة"})).toHaveAttribute("href","/academic-substitutions?grantId=g");
});
