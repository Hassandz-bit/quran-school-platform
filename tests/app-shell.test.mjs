import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = path => readFile(new URL(`../${path}`, import.meta.url), "utf8");

const [navigation, shell, locale, dashboard, financeNavigation, styles, sidebarScroll] = await Promise.all([
  read("client/src/lib/app-navigation.ts"),
  read("client/src/components/AppShell.tsx"),
  read("client/src/lib/locale.ts"),
  read("client/src/pages/Dashboard.tsx"),
  read("client/src/components/FinanceNavigation.tsx"),
  read("client/src/index.css"),
  read("client/src/hooks/useSidebarScroll.ts"),
]);

test("app shell keeps role-aware destinations isolated", () => {
  assert.match(navigation, /hasRole\(roles, "teacher"\)/);
  assert.match(navigation, /hasRole\(roles, "academic_supervisor"\)/);
  assert.match(navigation, /hasRole\(roles, "finance_officer"\)/);
  assert.match(navigation, /canViewMembers = false/);
  assert.match(navigation, /canManageSchool = isSchoolAdmin/);
  assert.match(shell, /fetchMembersAccess/);
  assert.match(shell, /canViewMembers/);
  assert.match(shell, /fetchAcademicReportsAccess/);
  assert.match(shell, /canViewAcademicReports/);
  assert.match(navigation, /\.slice\(0, 4\)/);
  assert.doesNotMatch(navigation, /service_role/i);
});

test("AppShell is the only visible desktop sidebar and mobile drawer", () => {
  assert.match(shell, /quranos-page-root/);
  assert.match(styles, /quranos-page-root > \.flex\.min-h-screen > aside:first-child/);
  assert.match(styles, /button\[aria-label="تبديل القائمة"\]/);
  assert.match(styles, /display: none !important/);
});

test("vertical and financial navigation restore scroll without route jumps", () => {
  assert.match(shell, /quranos:app-sidebar-scroll/);
  assert.match(sidebarScroll, /sessionStorage/);
  assert.match(sidebarScroll, /list\.scrollTop = saved/);
  assert.doesNotMatch(sidebarScroll, /scrollIntoView|window\.scrollTo/);
  assert.match(styles, /scrollbar-gutter: stable/);
  assert.match(financeNavigation, /quranos:finance-navigation-scroll/);
  assert.match(financeNavigation, /navigation\.scrollLeft = stored/);
  assert.match(financeNavigation, /overscroll-x-contain/);
});

test("app shell provides compact mobile navigation and an accessible localized drawer", () => {
  assert.match(shell, /aria-label=\{t\("shell\.bottomNavigation"\)\}/);
  assert.match(shell, /aria-label=\{t\("shell\.more"\)\}/);
  assert.match(locale, /"shell\.bottomNavigation": "التنقل السفلي"/);
  assert.match(locale, /"shell\.more": "المزيد"/);
  assert.match(shell, /min-h-12/);
  assert.match(shell, /pb-\[calc\(7rem\+env\(safe-area-inset-bottom\)\)\]/);
  assert.match(shell, /overflow-x-clip/);
  assert.match(shell, /variant\?: "dark" \| "light"/);
  assert.match(shell, /variant="light"/);
  assert.match(shell, /md:hidden/);
  assert.match(shell, /dir=\{direction\}/);
  assert.match(shell, /direction === "rtl" \? "right-0" : "left-0"/);
  assert.match(shell, /direction === "rtl" \? PanelRightClose : PanelLeftClose/);
});

test("dashboard uses reusable phase-one UI primitives", () => {
  assert.match(dashboard, /PageHeader/);
  assert.match(dashboard, /StatCard/);
  assert.match(dashboard, /QuickActionCard/);
  assert.match(dashboard, /EmptyState/);
});
