import type { LucideIcon } from "lucide-react";
import {
  Archive,
  Trophy,
  Bell,
  BriefcaseBusiness,
  BookOpen,
  Building2,
  BookOpenCheck,
  Mic,
  Repeat,
  Star,
  ChartNoAxesCombined,
  CreditCard,
  CalendarDays,
  ClipboardList,
  DollarSign,
  FileText,
  GraduationCap,
  Home,
  ReceiptText,
  UserRoundCheck,
  Users,
} from "lucide-react";
import { translate, type AppLocale } from "./locale.ts";

export type AppNavigationInput = {
  isSchoolAdmin: boolean;
  activeRoleCodes: readonly string[];
  canViewMembers?: boolean;
  canViewAcademicReports?: boolean;
  canViewSchoolTrack?: boolean;
  canViewRegistrations?: boolean;
  canViewDocuments?: boolean;
  enableExcellence?: boolean;
  enableSubstitutions?: boolean;
  locale?: AppLocale;
};

export type AppNavigationItem = {
  id:
    | "dashboard"
    | "branches"
    | "students"
    | "teachers"
    | "classes"
    | "excellence"
    | "paper-followup"
    | "teacher-session"
    | "academic-substitutions"
    | "attendance"
    | "memorization"
    | "teacher-recitation"
    | "teacher-revision"
    | "teacher-assessment"
    | "teacher-group"
    | "teacher-quran-card"
    | "academic-reports"
    | "school-track"
    | "finance"
    | "staff-payroll"
    | "receipts"
    | "registrations"
    | "documents"
    | "guardians"
    | "notifications"
    | "members"
    | "backups"
    | "subscription";
  label: string;
  path: string;
  group: "school" | "learning" | "management";
  icon: LucideIcon;
};

const hasRole = (roles: ReadonlySet<string>, role: string) => roles.has(role);

export function getAppNavigation({
  isSchoolAdmin,
  activeRoleCodes,
  canViewMembers = false,
  canViewAcademicReports = false,
  canViewSchoolTrack = false,
  canViewRegistrations = false,
  canViewDocuments = false,
  enableExcellence = false,
  enableSubstitutions = false,
  locale = "ar",
}: AppNavigationInput): AppNavigationItem[] {
  const roles = new Set(activeRoleCodes);
  const canManageSchool = isSchoolAdmin;
  const teacherOnly = hasRole(roles, "teacher") && !isSchoolAdmin && !hasRole(roles, "academic_supervisor") && !hasRole(roles, "branch_manager");
  const canUseLearning =
    isSchoolAdmin ||
    hasRole(roles, "teacher") ||
    hasRole(roles, "academic_supervisor") ||
    hasRole(roles, "branch_manager");
  const canUseFinance =
    isSchoolAdmin ||
    hasRole(roles, "finance_officer") ||
    hasRole(roles, "branch_manager");
  const canUseReceipts = canUseFinance || hasRole(roles, "registrar");
  const canUseRegistrations = canViewRegistrations;
  const canUseDocuments = canViewDocuments;
  const canUseMembers = isSchoolAdmin || canViewMembers;
  const canUseGuardians = isSchoolAdmin || hasRole(roles, "registrar");
  const canUseNotifications = isSchoolAdmin || roles.size > 0;

  return [
    ...(canManageSchool
      ? [
          {
            id: "dashboard" as const,
            label: translate(locale, "nav.dashboard"),
            path: "/dashboard",
            group: "school" as const,
            icon: Home,
          },
          {
            id: "subscription" as const,
            label: translate(locale, "nav.subscription"),
            path: "/subscription",
            group: "management" as const,
            icon: CreditCard,
          },
          {
            id: "students" as const,
            label: translate(locale, "nav.students"),
            path: "/students",
            group: "school" as const,
            icon: Users,
          },
          {
            id: "teachers" as const,
            label: translate(locale, "nav.teachers"),
            path: "/teachers",
            group: "school" as const,
            icon: GraduationCap,
          },
          {
            id: "classes" as const,
            label: translate(locale, "nav.classes"),
            path: "/classes",
            group: "school" as const,
            icon: BookOpen,
          },
        ]
      : []),
    ...(canManageSchool || roles.has("branch_manager") ? [{ id:"branches" as const, label:locale==="ar"?"إدارة الفروع":"Branch management", path:"/branches", group:"school" as const, icon:Building2 }] : []),
    ...(teacherOnly ? [{ id: "teacher-session" as const, label: locale === "ar" ? "مركز قيادة الحصة" : "Session command center", path: "/attendance/session", group: "learning" as const, icon: ClipboardList }] : []),
    ...(canUseLearning
      ? [
          {
            id: "attendance" as const,
            label: translate(locale, "nav.attendance"),
            path: "/attendance",
            group: "learning" as const,
            icon: CalendarDays,
          },
          {
            id: "memorization" as const,
            label: teacherOnly ? (locale === "ar" ? "حفظ الجديد" : "New memorization") : translate(locale, "nav.memorization"),
            path: teacherOnly ? "/memorization/hifz" : "/memorization",
            group: "learning" as const,
            icon: BookOpenCheck,
          },
        ]
      : []),
    ...(enableSubstitutions && canUseLearning ? [{id:"academic-substitutions" as const,label:locale==="ar"?"استخلاف المعلمين":"Teacher substitutions",path:"/academic-substitutions",group:"learning" as const,icon:UserRoundCheck}] : []),
    ...(enableExcellence && isSchoolAdmin ? [{id:"paper-followup" as const,label:locale==="ar"?"المتابعة الورقية الذكية":"Smart paper follow-up",path:"/paper-followup",group:"learning" as const,icon:ClipboardList}] : []),
    ...(enableExcellence && (isSchoolAdmin || roles.has("teacher")) ? [{id:"excellence" as const,label:locale==="ar"?"سباق المتميزين":"Race of excellence",path:"/excellence",group:"learning" as const,icon:Trophy}] : []),
    ...(teacherOnly ? [
      { id: "teacher-recitation" as const, label: locale === "ar" ? "التسميع الجديد" : "New recitation", path: "/memorization/recitation", group: "learning" as const, icon: Mic },
      { id: "teacher-revision" as const, label: locale === "ar" ? "المراجعة" : "Revision", path: "/memorization/revision", group: "learning" as const, icon: Repeat },
      { id: "teacher-assessment" as const, label: locale === "ar" ? "التقييمات" : "Assessments", path: "/memorization/assessment", group: "learning" as const, icon: Star },
      { id: "teacher-group" as const, label: locale === "ar" ? "الحفظ الجماعي" : "Group memorization", path: "/memorization/group", group: "learning" as const, icon: Users },
      { id: "teacher-quran-card" as const, label: locale === "ar" ? "البطاقة القرآنية" : "Quran progress card", path: "/memorization/student-card", group: "learning" as const, icon: BookOpen },
    ] : []),
    ...(canViewAcademicReports
      ? [
          {
            id: "academic-reports" as const,
            label: translate(locale, "nav.academicReports"),
            path: "/academic-reports",
            group: "learning" as const,
            icon: ChartNoAxesCombined,
          },
        ]
      : []),
    ...(canViewSchoolTrack
      ? [
          {
            id: "school-track" as const,
            label: translate(locale, "nav.schoolTrack"),
            path: "/school-track",
            group: "learning" as const,
            icon: GraduationCap,
          },
        ]
      : []),
    ...(canUseFinance
      ? [
          {
            id: "staff-payroll" as const,
            label: translate(locale, "nav.staffPayroll"),
            path: "/staff",
            group: "management" as const,
            icon: BriefcaseBusiness,
          },
          {
            id: "finance" as const,
            label: translate(locale, "nav.finance"),
            path: "/finance",
            group: "management" as const,
            icon: DollarSign,
          },
        ]
      : []),
    ...(canUseReceipts
      ? [
          {
            id: "receipts" as const,
            label: translate(locale, "nav.receipts"),
            path: "/receipts",
            group: "management" as const,
            icon: ReceiptText,
          },
        ]
      : []),
    ...(canUseRegistrations
      ? [
          {
            id: "registrations" as const,
            label: translate(locale, "nav.registrations"),
            path: "/registrations",
            group: "management" as const,
            icon: ClipboardList,
          },
        ]
      : []),
    ...(canUseDocuments
      ? [
          {
            id: "documents" as const,
            label: translate(locale, "nav.documents"),
            path: "/documents",
            group: "management" as const,
            icon: FileText,
          },
        ]
      : []),
    ...(canUseGuardians
      ? [
          {
            id: "guardians" as const,
            label: translate(locale, "nav.guardians"),
            path: "/guardians",
            group: "management" as const,
            icon: UserRoundCheck,
          },
        ]
      : []),
    ...(canUseNotifications
      ? [
          {
            id: "notifications" as const,
            label: translate(locale, "nav.notifications"),
            path: "/notifications",
            group: "management" as const,
            icon: Bell,
          },
        ]
      : []),
    ...(canUseMembers
      ? [
          {
            id: "members" as const,
            label: translate(locale, "nav.members"),
            path: "/members",
            group: "management" as const,
            icon: Users,
          },
        ]
      : []),
    ...(canManageSchool
      ? [
          {
            id: "backups" as const,
            label: translate(locale, "nav.backups"),
            path: "/backups",
            group: "management" as const,
            icon: Archive,
          },
        ]
      : []),
  ];
}

export function getBottomNavigation(
  navigation: readonly AppNavigationItem[]
): AppNavigationItem[] {
  const priority = [
    "dashboard",
    "branches",
    "teacher-session",
    "attendance",
    "students",
    "memorization",
    "notifications",
    "registrations",
    "documents",
    "academic-reports",
    "school-track",
    "finance",
    "guardians",
    "members",
  ] as const;

  return priority
    .map(id => navigation.find(item => item.id === id))
    .filter((item): item is AppNavigationItem => Boolean(item))
    .slice(0, 4);
}

export function getCurrentPageLabel(
  path: string,
  navigation: readonly AppNavigationItem[]
): string {
  const match =
    navigation.find(item => item.path === path) ??
    navigation.find(
      item => item.path !== "/dashboard" && path.startsWith(`${item.path}/`)
    );

  return match?.label ?? "QuranOS";
}
