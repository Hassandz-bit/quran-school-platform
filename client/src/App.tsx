import { lazy, Suspense, type ReactNode } from "react";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/NotFound";
import { Route, Switch, Redirect } from "wouter";
import { WebWorkProvider, useRememberPage } from "./contexts/WebWork";
import { isPaperWebAvailable } from "./lib/paper-web-only";
import ErrorBoundary from "./components/ErrorBoundary";
import ProtectedRoute from "./components/ProtectedRoute";
import BranchAcademicRoute from "./components/BranchAcademicRoute";
import BranchWorkspace from "./pages/BranchWorkspace";
import PlatformOwnerRoute from "./components/PlatformOwnerRoute";
import StaffRoute from "./components/StaffRoute";
import StudentsRoute from "./components/StudentsRoute";
import RegistrationRoute from "./components/RegistrationRoute";
import DocumentsRoute from "./components/DocumentsRoute";
import FinanceRoute from "./components/FinanceRoute";
import AttendanceRoute from "./components/AttendanceRoute";
import MemorizationRoute from "./components/MemorizationRoute";
import MembersRoute from "./components/MembersRoute";
import AcademicReportsRoute from "./components/AcademicReportsRoute";
import SchoolTrackRoute from "./components/SchoolTrackRoute";
import LoginRoute from "./components/LoginRoute";
import ParentRoute from "./components/ParentRoute";
import AppShell from "./components/AppShell";
import ParentShell from "./components/ParentShell";
import {
  captureGuardianInviteSession,
  captureTeacherInviteSession,
} from "./lib/invite-session";
import { AuthProvider, useAuth } from "./contexts/AuthContext";
import { LocaleProvider, useLocale } from "./contexts/LocaleContext";
import { ThemeProvider } from "./contexts/ThemeContext";
import type { TranslationKey } from "./lib/locale";
import Login from "./pages/Login";
import ForgotPassword from "./pages/ForgotPassword";
import ResetPassword from "./pages/ResetPassword";
import PostLoginRedirect from "./pages/PostLoginRedirect";

const OfflineAttendance = lazy(() => import("./pages/OfflineAttendance"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const PlatformOwnerDashboard = lazy(() => import("./pages/PlatformOwnerDashboard"));
const SchoolRegistration = lazy(() => import("./pages/SchoolRegistration"));
const SchoolSubscriptionPage = lazy(() => import("./pages/SchoolSubscriptionPage"));
const StudentsList = lazy(() => import("./pages/StudentsList"));
const AddStudentForm = lazy(() => import("./pages/AddStudentForm"));
const EditStudentForm = lazy(() => import("./pages/EditStudentForm"));
const ClassesList = lazy(() => import("./pages/ClassesList"));
const AddClassForm = lazy(() => import("./pages/AddClassForm"));
const TeachersList = lazy(() => import("./pages/TeachersList"));
const AddTeacherForm = lazy(() => import("./pages/AddTeacherForm"));
const EditTeacherForm = lazy(() => import("./pages/EditTeacherForm"));
const ClassDetails = lazy(() => import("./pages/ClassDetails"));
const TeacherDetails = lazy(() => import("./pages/TeacherDetails"));
const SchoolBackups = lazy(() => import("./pages/SchoolBackups"));

const FinanceDashboard = lazy(() => import("./pages/FinanceDashboard"));
const FeePlans = lazy(() => import("./pages/FeePlans"));
const StudentCharges = lazy(() => import("./pages/StudentCharges"));
const Payments = lazy(() => import("./pages/Payments"));
const Employees = lazy(() => import("./pages/Employees"));
const Payroll = lazy(() => import("./pages/Payroll"));
const PayrollHistory = lazy(() => import("./pages/PayrollHistory"));
const StaffAttendance = lazy(() => import("./pages/StaffAttendance"));
const StaffSchedules = lazy(() => import("./pages/StaffSchedules"));
const Treasury = lazy(() => import("./pages/Treasury"));
const TreasuryReconciliation = lazy(() => import("./pages/TreasuryReconciliation"));
const Expenses = lazy(() => import("./pages/Expenses"));
const FinancialReports = lazy(() => import("./pages/FinancialReports"));
const FinancialPeriodClose = lazy(() => import("./pages/FinancialPeriodClose"));
const FinancialStatements = lazy(() => import("./pages/FinancialStatements"));
const Receipts = lazy(() => import("./pages/Receipts"));
const Attendance = lazy(() => import("./pages/Attendance"));
const TeacherSession = lazy(() => import("./pages/TeacherSession"));
const Memorization = lazy(() => import("./pages/Memorization"));
const Members = lazy(() => import("./pages/Members"));
const Guardians = lazy(() => import("./pages/Guardians"));
const GuardianBulkImport = lazy(() => import("./pages/GuardianBulkImport"));
const Registrations = lazy(() => import("./pages/Registrations"));
const Documents = lazy(() => import("./pages/Documents"));
const ExcellenceRaces = lazy(() => import("./pages/ExcellenceRaces"));
const AcademicSubstitutions = lazy(() => import("./pages/AcademicSubstitutions"));
const ParentExcellenceCertificates = lazy(() => import("./pages/ParentExcellenceCertificates"));
const Notifications = lazy(() => import("./pages/Notifications"));
const Student360 = lazy(() => import("./pages/Student360"));
const StudentBulkImport = lazy(() => import("./pages/StudentBulkImport"));
const SmartPaperFollowup = lazy(() => import("./pages/SmartPaperFollowup"));
const SmartPaperRegistration = lazy(() => import("./pages/SmartPaperRegistration"));
const PrintableStudentRegistrationForm = lazy(() => import("./pages/PrintableStudentRegistrationForm"));
const AcademicReports = lazy(() => import("./pages/AcademicReports"));
const SchoolTrack = lazy(() => import("./pages/SchoolTrack"));
const AcceptInvite = lazy(() => import("./pages/AcceptInvite"));
const AcceptGuardianInvite = lazy(
  () => import("./pages/AcceptGuardianInvite")
);
const ParentHome = lazy(() => import("./pages/ParentHome"));
const ParentStudent = lazy(() => import("./pages/ParentStudent"));
const RosterAssignmentLauncher = lazy(
  () => import("./components/RosterAssignmentLauncher")
);

const ARABIC_MODULE_FALLBACKS: Partial<Record<TranslationKey, string>> = {
  "fallback.finance": "جارٍ تحميل الوحدة المالية...",
  "fallback.attendance": "جارٍ تحميل وحدة الحضور...",
  "fallback.memorization": "جارٍ تحميل وحدة متابعة الحفظ...",
  "fallback.members": "جارٍ تحميل دليل أعضاء المدرسة...",
  "fallback.registrations": "جارٍ تحميل متابعة التسجيل...",
  "fallback.documents": "جارٍ تحميل مركز الوثائق...",
  "fallback.schoolTrack": "جارٍ تحميل المسار المدرسي...",
};

function ModuleFallback({ labelKey }: { labelKey: TranslationKey }) {
  const { locale, direction, t } = useLocale();
  const label =
    locale === "ar" ? (ARABIC_MODULE_FALLBACKS[labelKey] ?? t(labelKey)) : t(labelKey);

  return (
    <main
      className="flex min-h-screen items-center justify-center bg-[#F7F8F3] p-4 text-[#173B2D]"
      dir={direction}
    >
      <div className="flex items-center gap-3" role="status">
        <span className="size-5 animate-spin rounded-full border-2 border-[#17663B]/30 border-t-[#17663B]" />
        <span className="text-sm font-medium">{label}</span>
      </div>
    </main>
  );
}

function FinancePageFallback() {
  return <ModuleFallback labelKey="fallback.finance" />;
}

function AttendancePageFallback() {
  return <ModuleFallback labelKey="fallback.attendance" />;
}

function MemorizationPageFallback() {
  return <ModuleFallback labelKey="fallback.memorization" />;
}

function Student360PageFallback() {
  return <ModuleFallback labelKey="fallback.student" />;
}

function AcademicReportsPageFallback() {
  return <ModuleFallback labelKey="fallback.academicReports" />;
}

function MembersPageFallback() {
  return <ModuleFallback labelKey="fallback.members" />;
}

function RegistrationPageFallback() {
  return <ModuleFallback labelKey="fallback.registrations" />;
}

function DocumentsPageFallback() {
  return <ModuleFallback labelKey="fallback.documents" />;
}

function AcceptInvitePageFallback() {
  return <ModuleFallback labelKey="fallback.invite" />;
}

function ParentPageFallback() {
  return <ModuleFallback labelKey="fallback.parent" />;
}

function NotificationsPageFallback() {
  return <ModuleFallback labelKey="fallback.notifications" />;
}

// Remember only pages whose individual guard has granted access.
function StaffPage({ children }: { children: ReactNode }) {
  useRememberPage();
  return <>{children}</>;
}

captureTeacherInviteSession();
captureGuardianInviteSession();

function Router() {
  const { locale } = useLocale();
  const { user, school, loading } = useAuth();
  const offlineSession =
    typeof navigator !== "undefined" &&
    !navigator.onLine &&
    Boolean(user?.id) &&
    !loading;
  const offlineAllowedPaths = ["/offline", "/attendance", "/memorization", "/academic-substitutions", "/login"];
  if (
    offlineSession &&
    typeof window !== "undefined" &&
    !offlineAllowedPaths.some(path =>
      window.location.pathname === path || window.location.pathname.startsWith(`${path}/`)
    )
  ) {
    return <Redirect to="/offline" />;
  }
  return (
    <Suspense fallback={<FinancePageFallback />}>
      <Switch>
        <Route path="/offline">
          <Suspense fallback={<FinancePageFallback />}>
            <OfflineAttendance />
          </Suspense>
        </Route>
        <Route path="/school-registration">
          <Suspense fallback={<FinancePageFallback />}>
            <SchoolRegistration />
          </Suspense>
        </Route>
        <Route path="/platform-owner">
          <PlatformOwnerRoute>
            <Suspense fallback={<FinancePageFallback />}>
              <PlatformOwnerDashboard />
            </Suspense>
          </PlatformOwnerRoute>
        </Route>
        <Route path="/login">
          <LoginRoute>
            <Login>
              <a href="/school-registration" className="mx-auto mt-3 block w-fit rounded-lg px-4 py-2 text-center text-sm font-bold text-[#0F5132] underline underline-offset-4 hover:bg-[#F7F5EF]">
                {locale === "ar" ? "تسجيل مدرسة جديدة" : "Register a new school"}
              </a>
            </Login>
          </LoginRoute>
        </Route>
        <Route path="/forgot-password" component={ForgotPassword} />
        <Route path="/reset-password" component={ResetPassword} />
        <Route path="/post-login" component={PostLoginRedirect} />
        <Route path="/accept-invite">
          <Suspense fallback={<AcceptInvitePageFallback />}>
            <AcceptInvite />
          </Suspense>
        </Route>
        <Route path="/accept-guardian-invite">
          <Suspense fallback={<AcceptInvitePageFallback />}>
            <AcceptGuardianInvite />
          </Suspense>
        </Route>
        <Route path="/parent/excellence-certificates">
          {isPaperWebAvailable() ? <ParentRoute><ParentShell><Suspense fallback={<NotificationsPageFallback />}><ParentExcellenceCertificates key={user?.id??"anonymous"} /></Suspense></ParentShell></ParentRoute> : <Redirect to="/parent" />}
        </Route>
        <Route path="/parent/notifications">
          <ParentRoute>
            <ParentShell>
              <Suspense fallback={<NotificationsPageFallback />}>
                <Notifications />
              </Suspense>
            </ParentShell>
          </ParentRoute>
        </Route>
        <Route path="/parent/students/:studentId">
          <ParentRoute>
            <ParentShell>
              <Suspense fallback={<ParentPageFallback />}>
                <ParentStudent />
              </Suspense>
            </ParentShell>
          </ParentRoute>
        </Route>
        <Route path="/parent">
          <ParentRoute>
            <ParentShell>
              <Suspense fallback={<ParentPageFallback />}>
                <ParentHome />
              </Suspense>
            </ParentShell>
          </ParentRoute>
        </Route>
        <Route path="/students/smart-registration">
          {isPaperWebAvailable() ? <StudentsRoute requireManage><StaffPage><SmartPaperRegistration key={(user?.id??"anonymous")+":"+(school?.id??"no-school")} /></StaffPage></StudentsRoute> : <Redirect to="/students" />}
        </Route>
        <Route path="/students/registration-form">
          <StudentsRoute requireManage>
            <Suspense fallback={<Student360PageFallback />}>
              <StaffPage><PrintableStudentRegistrationForm /></StaffPage>
            </Suspense>
          </StudentsRoute>
        </Route>
        <Route path="/">
          {loading ? <FinancePageFallback /> : <Redirect to={offlineSession ? "/offline" : "/post-login"} />}
        </Route>
        <Route component={StaffWorkspace} />
      </Switch>
    </Suspense>
  );
}

// Keep the navigation outside both page permission checks and lazy imports.
// Standalone forms, public pages and the guardian portal are routed above.
function StaffWorkspace() {
  const { user, school, isSchoolAdmin, activeRoleCodes } = useAuth();
  return (
    <StaffRoute>
      <AppShell key={JSON.stringify([user?.id, school?.id, isSchoolAdmin, [...activeRoleCodes].sort()])}>
        <StaffPages />
      </AppShell>
    </StaffRoute>
  );
}

function StaffPages() {
  const { user, school, loading, authorizationLoading, isSchoolAdmin, activeRoleCodes } = useAuth();
  const { locale } = useLocale();
  return (
    <Suspense fallback={<div className="p-6 text-center" role="status">{locale === "ar" ? "جارٍ التحميل…" : "Loading…"}</div>}>
      <Switch>
        <Route path="/subscription">
          <ProtectedRoute>
            <StaffPage><SchoolSubscriptionPage /></StaffPage>
          </ProtectedRoute>
        </Route>
        <Route path="/dashboard">
          <ProtectedRoute><StaffPage><Dashboard /></StaffPage></ProtectedRoute>
        </Route>
        <Route path="/students/import">
          <StudentsRoute requireManage>
            <StaffPage>
              <Suspense fallback={<Student360PageFallback />}>
                <StudentBulkImport />
              </Suspense>
            </StaffPage>
          </StudentsRoute>
        </Route>
        <Route path="/students/new">
          <StudentsRoute requireManage><StaffPage><AddStudentForm /></StaffPage></StudentsRoute>
        </Route>
        <Route path="/students/:studentId/edit">
          <StudentsRoute requireManage><StaffPage><EditStudentForm /></StaffPage></StudentsRoute>
        </Route>
        <Route path="/students/:studentId">
          <StudentsRoute>
            <StaffPage>
              <Suspense fallback={<Student360PageFallback />}>
                <Student360 />
              </Suspense>
            </StaffPage>
          </StudentsRoute>
        </Route>
        <Route path="/students">
          <StudentsRoute>
            <StaffPage>
              <StudentsList />
              <Suspense fallback={null}>
                <RosterAssignmentLauncher mode="student-class" />
              </Suspense>
            </StaffPage>
          </StudentsRoute>
        </Route>
        <Route path="/branches"><StaffPage><BranchWorkspace /></StaffPage></Route>
        <Route path="/classes">
          <BranchAcademicRoute module="classes">
            <StaffPage>
              <ClassesList />
              <Suspense fallback={null}>
                <RosterAssignmentLauncher mode="class-teacher" />
              </Suspense>
            </StaffPage>
          </BranchAcademicRoute>
        </Route>
        <Route path="/classes/new">
          <BranchAcademicRoute module="classes" requireManage><StaffPage><AddClassForm /></StaffPage></BranchAcademicRoute>
        </Route>
        <Route path="/classes/:classId">
          <BranchAcademicRoute module="classes"><StaffPage><ClassDetails /></StaffPage></BranchAcademicRoute>
        </Route>
        <Route path="/teachers">
          <BranchAcademicRoute module="teachers"><StaffPage><TeachersList /></StaffPage></BranchAcademicRoute>
        </Route>
        <Route path="/teachers/new">
          <BranchAcademicRoute module="teachers" requireManage><StaffPage><AddTeacherForm /></StaffPage></BranchAcademicRoute>
        </Route>
        <Route path="/teachers/:teacherId/edit">
          <BranchAcademicRoute module="teachers" requireManage><StaffPage><EditTeacherForm /></StaffPage></BranchAcademicRoute>
        </Route>
        <Route path="/teachers/:teacherId">
          <BranchAcademicRoute module="teachers"><StaffPage><TeacherDetails /></StaffPage></BranchAcademicRoute>
        </Route>
        <Route path="/registrations">
          <RegistrationRoute>
            <StaffPage>
              <Suspense fallback={<RegistrationPageFallback />}>
                <Registrations />
              </Suspense>
            </StaffPage>
          </RegistrationRoute>
        </Route>
        <Route path="/documents">
          <DocumentsRoute>
            <StaffPage>
              <Suspense fallback={<DocumentsPageFallback />}>
                <Documents />
              </Suspense>
            </StaffPage>
          </DocumentsRoute>
        </Route>
        <Route path="/guardians/import">
          <StaffRoute>
            <StaffPage>
              <Suspense fallback={<ParentPageFallback />}>
                <GuardianBulkImport />
              </Suspense>
            </StaffPage>
          </StaffRoute>
        </Route>
        <Route path="/guardians">
          <StaffRoute>
            <StaffPage>
              <Suspense fallback={<ParentPageFallback />}>
                <Guardians />
              </Suspense>
            </StaffPage>
          </StaffRoute>
        </Route>
        <Route path="/notifications">
          <StaffRoute>
            <StaffPage>
              <Suspense fallback={<NotificationsPageFallback />}>
                <Notifications />
              </Suspense>
            </StaffPage>
          </StaffRoute>
        </Route>
        <Route path="/receipts">
          <StaffRoute>
            <StaffPage>
              <Suspense fallback={<FinancePageFallback />}>
                <Receipts />
              </Suspense>
            </StaffPage>
          </StaffRoute>
        </Route>
        <Route path="/finance">
          <FinanceRoute><StaffPage><FinanceDashboard /></StaffPage></FinanceRoute>
        </Route>
        <Route path="/finance/fee-plans">
          <FinanceRoute><StaffPage><FeePlans /></StaffPage></FinanceRoute>
        </Route>
        <Route path="/finance/charges">
          <FinanceRoute><StaffPage><StudentCharges /></StaffPage></FinanceRoute>
        </Route>
        <Route path="/finance/payments">
          <FinanceRoute><StaffPage><Payments /></StaffPage></FinanceRoute>
        </Route>
        <Route path="/staff/attendance">
          <FinanceRoute><StaffPage><StaffAttendance /></StaffPage></FinanceRoute>
        </Route>
        <Route path="/staff/schedules">
          <FinanceRoute><StaffPage><StaffSchedules /></StaffPage></FinanceRoute>
        </Route>
        <Route path="/staff/payroll/history">
          <FinanceRoute><StaffPage><PayrollHistory /></StaffPage></FinanceRoute>
        </Route>
        <Route path="/staff/payroll">
          <FinanceRoute><StaffPage><Payroll /></StaffPage></FinanceRoute>
        </Route>
        <Route path="/staff">
          <FinanceRoute><StaffPage><Employees /></StaffPage></FinanceRoute>
        </Route>
        <Route path="/finance/payroll/history"><Redirect to="/staff/payroll/history" /></Route>
        <Route path="/finance/payroll"><Redirect to="/staff/payroll" /></Route>
        <Route path="/finance/treasury/reconciliation">
          <FinanceRoute><StaffPage><TreasuryReconciliation /></StaffPage></FinanceRoute>
        </Route>
        <Route path="/finance/treasury">
          <FinanceRoute><StaffPage><Treasury /></StaffPage></FinanceRoute>
        </Route>
        <Route path="/finance/expenses">
          <FinanceRoute><StaffPage><Expenses /></StaffPage></FinanceRoute>
        </Route>
        <Route path="/finance/period-close">
          <FinanceRoute><StaffPage><FinancialPeriodClose /></StaffPage></FinanceRoute>
        </Route>
        <Route path="/finance/statements">
          <FinanceRoute><StaffPage><FinancialStatements /></StaffPage></FinanceRoute>
        </Route>
        <Route path="/finance/reports">
          <FinanceRoute><StaffPage><FinancialReports /></StaffPage></FinanceRoute>
        </Route>
        <Route path="/academic-substitutions">
          <AttendanceRoute>{isPaperWebAvailable() && (isSchoolAdmin || activeRoleCodes.some(r=>["teacher","branch_manager","academic_supervisor"].includes(r))) ? <StaffPage><Suspense fallback={<AttendancePageFallback />}><AcademicSubstitutions key={(user?.id??"")+":"+(school?.id??"")} /></Suspense></StaffPage> : <Redirect to="/dashboard" />}</AttendanceRoute>
        </Route>
        <Route path="/paper-followup">
          {loading || authorizationLoading ? <AttendancePageFallback /> : isPaperWebAvailable() && isSchoolAdmin ? <ProtectedRoute><StaffPage><Suspense fallback={<AttendancePageFallback />}><SmartPaperFollowup key={(user?.id??"")+":"+(school?.id??"")} /></Suspense></StaffPage></ProtectedRoute> : <Redirect to="/dashboard" />}
        </Route>
        <Route path="/excellence">
          {isPaperWebAvailable() && (isSchoolAdmin || activeRoleCodes.includes("teacher")) ? <ProtectedRoute><StaffPage><Suspense fallback={<AttendancePageFallback />}><ExcellenceRaces key={(user?.id??"")+":"+(school?.id??"")} /></Suspense></StaffPage></ProtectedRoute> : <Redirect to="/dashboard" />}
        </Route>
        <Route path="/attendance/session">
          <AttendanceRoute><StaffPage><TeacherSession /></StaffPage></AttendanceRoute>
        </Route>
        <Route path="/attendance">
          <AttendanceRoute>
            <StaffPage>
              <Suspense fallback={<AttendancePageFallback />}>
                <Attendance />
              </Suspense>
            </StaffPage>
          </AttendanceRoute>
        </Route>
        <Route path="/school-track">
          <SchoolTrackRoute>
            <StaffPage>
              <Suspense fallback={<ModuleFallback labelKey="fallback.schoolTrack" />}>
                <SchoolTrack />
              </Suspense>
            </StaffPage>
          </SchoolTrackRoute>
        </Route>
        <Route path="/academic-reports">
          <AcademicReportsRoute>
            <StaffPage>
              <Suspense fallback={<AcademicReportsPageFallback />}>
                <AcademicReports />
              </Suspense>
            </StaffPage>
          </AcademicReportsRoute>
        </Route>
        <Route path="/memorization/hifz">
          <MemorizationRoute><StaffPage><Suspense fallback={<MemorizationPageFallback />}><Memorization key="hifz" section="hifz" /></Suspense></StaffPage></MemorizationRoute>
        </Route>
        <Route path="/memorization/recitation">
          <MemorizationRoute><StaffPage><Suspense fallback={<MemorizationPageFallback />}><Memorization key="recitation" section="recitation" /></Suspense></StaffPage></MemorizationRoute>
        </Route>
        <Route path="/memorization/revision">
          <MemorizationRoute><StaffPage><Suspense fallback={<MemorizationPageFallback />}><Memorization key="revision" section="revision" /></Suspense></StaffPage></MemorizationRoute>
        </Route>
        <Route path="/memorization/assessment">
          <MemorizationRoute><StaffPage><Suspense fallback={<MemorizationPageFallback />}><Memorization key="assessment" section="assessment" /></Suspense></StaffPage></MemorizationRoute>
        </Route>
        <Route path="/memorization/student-card">
          <MemorizationRoute><StaffPage><Suspense fallback={<MemorizationPageFallback />}><Memorization key="student-card" section="student-card" /></Suspense></StaffPage></MemorizationRoute>
        </Route>
        <Route path="/memorization/group">
          <MemorizationRoute><StaffPage><Suspense fallback={<MemorizationPageFallback />}><Memorization key="group" section="group" /></Suspense></StaffPage></MemorizationRoute>
        </Route>
        <Route path="/memorization">
          <MemorizationRoute>
            <StaffPage>
              <Suspense fallback={<MemorizationPageFallback />}>
                <Memorization />
              </Suspense>
            </StaffPage>
          </MemorizationRoute>
        </Route>
        <Route path="/members">
          <MembersRoute>
            <StaffPage>
              <Suspense fallback={<MembersPageFallback />}>
                <Members />
              </Suspense>
            </StaffPage>
          </MembersRoute>
        </Route>
        <Route path="/backups">
          <ProtectedRoute><StaffPage><SchoolBackups /></StaffPage></ProtectedRoute>
        </Route>
        <Route component={NotFound} />
      </Switch>
    </Suspense>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <LocaleProvider>
          <ThemeProvider defaultTheme="light" switchable={isPaperWebAvailable()}>
            <TooltipProvider>
              <Toaster />
              <WebWorkProvider><Router /></WebWorkProvider>
            </TooltipProvider>
          </ThemeProvider>
        </LocaleProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
