import { scopeBranches, requestedBranch, branchUrl, chooseBranch } from "@/lib/branch-workspace";
import { ModeSummary } from "@/components/ClassStudyModes";
import { useWorkState } from "@/contexts/WebWork";
import SafeEntityDeleteButton from "@/components/SafeEntityDeleteButton";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  BookOpen,
  DollarSign,
  GraduationCap,
  Home,
  LogOut,
  Menu,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Users,
  X,
} from "lucide-react";
import { useLocation } from "wouter";
import { useAuth } from "@/contexts/AuthContext";
import { useLocale } from "@/contexts/LocaleContext";
import {
  fetchSchoolBranches,
  fetchSchoolClasses,
  getDuwamKey,
  getDuwamLabel,
  translateClassStatus,
  type ClassBranch,
  type ClassRow,
  type ClassStatus,
} from "@/lib/classes";
import { toast } from "sonner";
import ManagedDuwams from "@/components/ManagedDuwams";

const statusOptions: ClassStatus[] = ["active", "inactive", "archived"];

const ClassesList: React.FC = () => {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const { locale: language, direction } = useLocale();
  const [searchQuery, setSearchQuery] = useWorkState("searchQuery", "");
  const [filterBranch, setFilterBranch] = useWorkState("filterBranch", () => requestedBranch() ?? "all");
  const [filterStatus, setFilterStatus] = useWorkState("filterStatus", "all");
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [manageableBranches, setManageableBranches] = useState<Set<string>>(new Set());
  const [branches, setBranches] = useState<ClassBranch[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [hasLoadError, setHasLoadError] = useState(false);
  const [, setLocation] = useLocation();
  const { school, signOut, isSchoolAdmin, activeRoleCodes } = useAuth();

  const content = {
    ar: {
      dashboard: "لوحة التحكم",
      school: "المدرسة القرآنية",
      students: "الطلاب",
      teachers: "المعلمون",
      classes: "الفروع والحلقات",
      finance: "المالية",
      settings: "الإعدادات",
      logout: "تسجيل الخروج",
      comingSoon: "قريبًا",
      addClass: "إضافة حلقة",
      search: "البحث باسم الحلقة أو رمزها...",
      allBranches: "جميع الفروع",
      allStatuses: "جميع الحالات",
      name: "اسم الحلقة",
      code: "رمز الحلقة",
      branch: "الفرع",
      schedule: "التوقيت", duwam: "الدوام", duwamCount: "حلقة",
      status: "الحالة",
      noSchedule: "غير محدد",
      unavailable: "غير متاح",
      loading: "جارٍ تحميل الحلقات...",
      loadError: "تعذر تحميل قائمة الحلقات حاليًا.",
      retry: "إعادة المحاولة",
      empty: "لم تتم إضافة أي حلقة بعد.",
      noResults: "لا توجد نتائج مطابقة.",
      openDetails: "عرض تفاصيل الحلقة",
    },
    en: {
      dashboard: "Dashboard",
      school: "Quran School",
      students: "Students",
      teachers: "Teachers",
      classes: "Branches & Classes",
      finance: "Finance",
      settings: "Settings",
      logout: "Sign Out",
      comingSoon: "Coming soon",
      addClass: "Add Class",
      search: "Search by class name or code...",
      allBranches: "All Branches",
      allStatuses: "All Statuses",
      name: "Class name",
      code: "Class code",
      branch: "Branch",
      schedule: "Schedule", duwam: "Duwam", duwamCount: "classes",
      status: "Status",
      noSchedule: "Not set",
      unavailable: "Unavailable",
      loading: "Loading classes...",
      loadError: "Classes could not be loaded right now.",
      retry: "Try again",
      empty: "No classes have been added yet.",
      noResults: "No matching results.",
      openDetails: "View class details",
    },
  };
  const t = content[language];

  const loadClasses = useCallback(async () => {
    if (!school?.id) {
      setIsLoading(false);
      setHasLoadError(true);
      return;
    }

    setIsLoading(true);
    setHasLoadError(false);

    try {
      const [classRows, allBranchRows] = await Promise.all([
        fetchSchoolClasses(school.id),
        fetchSchoolBranches(school.id),
      ]);
      const branchRows = await scopeBranches(school.id, allBranchRows, "classes");
      const visibleIds = new Set(branchRows.map(branch => branch.id));
      const scopedRows = classRows.filter(row => visibleIds.has(row.branch_id));
      setFilterBranch(previous => chooseBranch(branchRows, requestedBranch(), previous, isSchoolAdmin || !activeRoleCodes.includes("branch_manager")));

      setClasses(scopedRows);
      setManageableBranches(new Set((await scopeBranches(school.id, branchRows, "classes", true)).map(b => b.id)));
      setBranches(branchRows);
    } catch {
      setHasLoadError(true);
    } finally {
      setIsLoading(false);
    }
  }, [school?.id, isSchoolAdmin, activeRoleCodes.includes("branch_manager")]);

  useEffect(() => {
    void loadClasses();
  }, [loadClasses]);

  const handleLogout = async () => {
    try {
      const { error } = await signOut();
      if (error) {
        toast.error("تعذر تسجيل الخروج حاليًا. حاول مرة أخرى.");
        return;
      }
      setLocation("/login");
    } catch {
      toast.error("تعذر تسجيل الخروج حاليًا. حاول مرة أخرى.");
    }
  };

  const menuItems = [
    { label: t.dashboard, icon: Home, path: "/dashboard", badge: null },
    { label: t.students, icon: Users, path: "/students", badge: null },
    { label: t.teachers, icon: GraduationCap, path: "/teachers", badge: null },
    { label: t.classes, icon: BookOpen, path: "/classes", badge: null },
    { label: t.finance, icon: DollarSign, path: "/finance", badge: null },
    { label: t.settings, icon: Settings, path: null, badge: null },
  ];

  const branchNames = useMemo(
    () => new Map(branches.map(branch => [branch.id, branch.name])),
    [branches]
  );

  const filteredClasses = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase();

    return classes.filter(classItem => {
      const searchable = `${classItem.name} ${classItem.code}`.toLocaleLowerCase();
      const matchesSearch = query === "" || searchable.includes(query);
      const matchesBranch =
        filterBranch === "all" || classItem.branch_id === filterBranch;
      const matchesStatus =
        filterStatus === "all" || classItem.status === filterStatus;
      return matchesSearch && matchesBranch && matchesStatus;
    });
  }, [classes, filterBranch, filterStatus, searchQuery]);

  const duwamGroups = useMemo(() => {
    const groups = new Map<string, { label: string; classes: ClassRow[] }>();
    for (const classItem of filteredClasses) {
      const key = getDuwamKey(classItem);
      if (!key) continue;
      const current = groups.get(key) ?? { label: getDuwamLabel(classItem, language), classes: [] };
      current.classes.push(classItem);
      groups.set(key, current);
    }
    return [...groups.entries()].filter(([, group]) => group.classes.length > 1).map(([key, group]) => ({ key, ...group }));
  }, [filteredClasses, language]);


  const getStatusBadge = (status: ClassStatus) => {
    const styles: Record<ClassStatus, string> = {
      active: "bg-[#0B4738]/10 text-[#0B4738] border-[#0B4738]/20",
      inactive: "bg-amber-50 text-amber-700 border-amber-200",
      archived: "bg-gray-100 text-gray-700 border-gray-200",
    };
    return styles[status];
  };

  const SidebarContent = () => (
    <>
      <div className="p-5 border-b border-white/10">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg flex items-center justify-center bg-[#C8A26A]">
            <span className="text-lg font-bold text-[#0B4738]">ق</span>
          </div>
          {sidebarOpen && (
            <span className="text-white font-semibold text-sm">
              {school?.name ?? t.school}
            </span>
          )}
        </div>
      </div>
      <nav className="flex-1 p-3 space-y-1">
        {menuItems.map(item => (
          <a
            key={item.label}
            href={item.path ?? "#"}
            onClick={event => {
              event.preventDefault();
              if (item.path) {
                setLocation(item.path);
                setMobileSidebarOpen(false);
              }
            }}
            aria-disabled={!item.path}
            className={`flex items-center gap-3 px-4 py-3 rounded-lg transition-all duration-200 ${
              item.path === "/classes"
                ? "bg-white/15 text-white"
                : item.path
                  ? "text-white/80 hover:bg-white/10 hover:text-white"
                  : "cursor-not-allowed text-white/45"
            }`}
          >
            <item.icon size={20} />
            {sidebarOpen && (
              <>
                <span className="text-sm font-medium">{item.label}</span>
                {item.badge && (
                  <span className="ms-auto rounded-full bg-white/10 px-2 py-0.5 text-[10px] text-white/70">
                    {item.badge}
                  </span>
                )}
              </>
            )}
          </a>
        ))}
      </nav>
      <div className="p-3 border-t border-white/10">
        <button
          onClick={handleLogout}
          className="w-full flex items-center gap-3 px-4 py-3 rounded-lg text-white/70 hover:bg-red-500/20 hover:text-white transition-all duration-200"
        >
          <LogOut size={20} />
          {sidebarOpen && (
            <span className="text-sm font-medium">{t.logout}</span>
          )}
        </button>
      </div>
    </>
  );

  const renderLoadedContent = () => {
    if (classes.length === 0) {
      return (
        <>
          {school?.id && <ManagedDuwams key={filterBranch} schoolId={school.id} branches={filterBranch === "all" ? branches : branches.filter(b => b.id === filterBranch)} classes={classes} onBranchesChanged={() => void loadClasses()} />}
          <Card className="p-10 text-center text-gray-500 border border-gray-100">
            {t.empty}
          </Card>
        </>
      );
    }

    return (
      <>
        {school?.id && <ManagedDuwams key={filterBranch} schoolId={school.id} branches={filterBranch === "all" ? branches : branches.filter(b => b.id === filterBranch)} classes={classes} onBranchesChanged={() => void loadClasses()} />}
        <Card className="p-4 border border-gray-100">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div className="relative">
              <Search
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400"
                size={18}
              />
              <Input
                placeholder={t.search}
                value={searchQuery}
                onChange={event => setSearchQuery(event.target.value)}
                className="pr-10 h-10"
              />
            </div>
            <select
              value={filterBranch}
              onChange={event => setFilterBranch(event.target.value)}
              className="h-10 rounded-lg border border-gray-200 px-3 text-sm bg-white text-[#2C3E50]"
            >
              {(isSchoolAdmin || !activeRoleCodes.includes("branch_manager")) && <option value="all">{t.allBranches}</option>}
              {branches.map(branch => (
                <option key={branch.id} value={branch.id}>
                  {branch.name}
                </option>
              ))}
            </select>
            <select
              value={filterStatus}
              onChange={event => setFilterStatus(event.target.value)}
              className="h-10 rounded-lg border border-gray-200 px-3 text-sm bg-white text-[#2C3E50]"
            >
              <option value="all">{t.allStatuses}</option>
              {statusOptions.map(status => (
                <option key={status} value={status}>
                  {translateClassStatus(status, language)}
                </option>
              ))}
            </select>
          </div>
        </Card>

        {duwamGroups.length > 0 && (
          <section className="space-y-3">
            <div><h2 className="text-lg font-bold text-[#173B2D]">{t.duwam}</h2><p className="text-sm text-gray-500">{language === "ar" ? "تجميع الحلقات المتشاركة في أيام الدراسة والتوقيت نفسه." : "Classes sharing the same study days and times."}</p></div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {duwamGroups.map(group => <Card key={group.key} className="border border-[#DCE8E0] p-4"><p className="text-sm font-bold text-[#17663B]">{t.duwam} · {group.label}</p><p className="mt-2 text-xs text-gray-500">{group.classes.length} {t.duwamCount}</p><div className="mt-3 flex flex-wrap gap-2">{group.classes.map(item => <button key={item.id} type="button" onClick={() => setLocation("/classes/" + item.id)} className="rounded-full bg-[#EEF6F0] px-3 py-1 text-xs font-medium text-[#173B2D] hover:bg-[#DCEFE2]">{item.name}</button>)}</div></Card>)}
            </div>
          </section>
        )}

        <Card className="hidden md:block border border-gray-100 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200">
                  {[t.name, t.code, t.branch, t.schedule, t.status].map(heading => (
                    <th
                      key={heading}
                      className="text-right px-4 py-3 text-xs font-semibold text-gray-500 uppercase"
                    >
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filteredClasses.length > 0 ? (
                  filteredClasses.map(classItem => (
                    <tr
                      key={classItem.id}
                      onClick={() => setLocation(`/classes/${classItem.id}`)}
                      className="cursor-pointer border-b border-gray-100 transition-colors hover:bg-gray-50/70"
                    >
                      <td className="px-4 py-3 font-medium text-[#2C3E50] text-sm">
                        <button
                          type="button"
                          aria-label={`${t.openDetails}: ${classItem.name}`}
                          className="text-start font-medium underline-offset-4 hover:text-[#17663B] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F855A]"
                          onClick={() => setLocation(`/classes/${classItem.id}`)}
                        >
                          {classItem.name}
                        </button>
                        <ModeSummary modes={classItem.study_modes} ar={language==="ar"}/>
                      </td>
                      <td className="px-4 py-3 text-sm text-gray-600 font-mono" dir="ltr">
                        {classItem.code}
                      </td>
                      <td className="px-4 py-3 text-sm text-gray-600">
                        {branchNames.get(classItem.branch_id) ?? t.unavailable}
                      </td>
                      <td className="px-4 py-3 text-sm text-gray-600">
                        {classItem.schedule_label ?? t.noSchedule}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex px-2.5 py-1 rounded-full text-xs font-medium border ${getStatusBadge(classItem.status)}`}
                        >
                          {translateClassStatus(classItem.status, language)}
                        </span>
                        {school?.id && manageableBranches.has(classItem.branch_id) && <div className="mt-2"><SafeEntityDeleteButton schoolId={school.id} kind="class" entityId={classItem.id} name={classItem.name} onDeleted={()=>void loadClasses()} /></div>}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-gray-500">
                      {t.noResults}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>

        <div className="md:hidden space-y-3">
          {filteredClasses.length > 0 ? (
            filteredClasses.map(classItem => (
              <Card
                key={classItem.id}
                role="link"
                tabIndex={0}
                aria-label={`${t.openDetails}: ${classItem.name}`}
                onClick={() => setLocation(`/classes/${classItem.id}`)}
                onKeyDown={event => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    setLocation(`/classes/${classItem.id}`);
                  }
                }}
                className="cursor-pointer border border-gray-100 p-4 transition hover:border-[#CDE4D2] hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F855A]"
              >
                <div className="flex items-start justify-between gap-3 mb-3">
                  <div>
                    <p className="font-semibold text-[#2C3E50]">{classItem.name}</p>
                    <ModeSummary modes={classItem.study_modes} ar={language==="ar"}/>
                    <p className="mt-1 text-xs text-gray-500 font-mono" dir="ltr">
                      {classItem.code}
                    </p>
                  </div>
                  <span
                    className={`inline-flex px-2.5 py-1 rounded-full text-xs font-medium border ${getStatusBadge(classItem.status)}`}
                  >
                    {translateClassStatus(classItem.status, language)}
                  </span>
                </div>
                <dl className="space-y-2 text-sm text-gray-600">
                  <div><dt className="inline text-gray-400">{t.branch}: </dt><dd className="inline">{branchNames.get(classItem.branch_id) ?? t.unavailable}</dd></div>
                  <div><dt className="inline text-gray-400">{t.schedule}: </dt><dd className="inline">{classItem.schedule_label ?? t.noSchedule}</dd></div>
                </dl>
                {school?.id && manageableBranches.has(classItem.branch_id) && <div className="mt-3"><SafeEntityDeleteButton schoolId={school.id} kind="class" entityId={classItem.id} name={classItem.name} onDeleted={()=>void loadClasses()} /></div>}
              </Card>
            ))
          ) : (
            <Card className="p-8 text-center text-gray-500 border border-gray-100">
              {t.noResults}
            </Card>
          )}
        </div>
      </>
    );
  };

  return (
    <div
      className="min-h-screen bg-[#F8F9FA] flex"
      dir={direction}
    >
      <aside
        className={`hidden md:flex ${sidebarOpen ? "w-64" : "w-20"} flex-col transition-all duration-300 shadow-xl`}
        style={{ backgroundColor: "#0B4738" }}
      >
        <SidebarContent />
      </aside>

      {mobileSidebarOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div
            className="absolute inset-0 bg-black/50"
            onClick={() => setMobileSidebarOpen(false)}
          />
          <aside
            className="absolute top-0 right-0 bottom-0 w-64 flex flex-col shadow-xl"
            style={{ backgroundColor: "#0B4738" }}
          >
            <SidebarContent />
          </aside>
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-white border-b border-gray-200 px-4 md:px-6 py-4 flex items-center justify-between shadow-sm">
          <div className="flex items-center gap-3">
            <button
              onClick={() => {
                if (window.innerWidth < 768) {
                  setMobileSidebarOpen(!mobileSidebarOpen);
                } else {
                  setSidebarOpen(!sidebarOpen);
                }
              }}
              className="p-2 hover:bg-gray-100 rounded-lg transition-colors"
              aria-label={language === "ar" ? "القائمة" : "Menu"}
            >
              {mobileSidebarOpen ? (
                <X size={22} className="text-gray-600" />
              ) : (
                <Menu size={22} className="text-gray-600" />
              )}
            </button>
            <h2 className="text-lg font-semibold text-[#2C3E50] hidden sm:block">
              {school?.name ?? t.school}
            </h2>
          </div>
        </header>

        <main className="flex-1 overflow-auto p-4 md:p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold text-[#2C3E50]">{t.classes}</h1>
              <p className="mt-1 text-sm text-gray-500">{school?.name ?? t.school}</p>
            </div>
            {(filterBranch === "all" ? manageableBranches.size > 0 : manageableBranches.has(filterBranch)) && <Button
              onClick={() => setLocation(branchUrl("/classes/new", filterBranch))}
              className="flex items-center gap-2 text-white font-medium rounded-xl shadow-md hover:shadow-lg transition-all active:scale-[0.97]"
              style={{ backgroundColor: "#0B4738" }}
            >
              <Plus size={18} />
              {t.addClass}
            </Button>}
          </div>

          {isLoading ? (
            <Card className="p-10 text-center text-gray-500 border border-gray-100">
              <RefreshCw className="mx-auto mb-3 animate-spin" size={24} />
              {t.loading}
            </Card>
          ) : hasLoadError ? (
            <Card className="p-10 text-center border border-red-100">
              <p className="text-red-700 mb-4">{t.loadError}</p>
              <Button variant="outline" onClick={() => void loadClasses()}>
                <RefreshCw size={16} />
                {t.retry}
              </Button>
            </Card>
          ) : (
            renderLoadedContent()
          )}
        </main>
      </div>
    </div>
  );
};

export default ClassesList;
