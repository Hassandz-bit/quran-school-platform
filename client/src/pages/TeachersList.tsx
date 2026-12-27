import { scopeBranches, requestedBranch, branchUrl, chooseBranch } from "@/lib/branch-workspace";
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
  Pencil,
  RefreshCw,
  Search,
  Settings,
  Users,
  X,
} from "lucide-react";
import { useLocation } from "wouter";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { useLocale } from "@/contexts/LocaleContext";
import {
  fetchSchoolTeachers,
  fetchTeacherBranches,
  fetchTeacherManageableBranchIds,
  translateTeacherGender,
  translateTeacherStatus,
  type TeacherBranch,
  type TeacherRow,
  type TeacherStatus,
} from "@/lib/teachers";

const statusOptions: TeacherStatus[] = [
  "active",
  "inactive",
  "on_leave",
  "archived",
];

const TeachersList: React.FC = () => {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const { locale: language, direction } = useLocale();
  const [searchQuery, setSearchQuery] = useWorkState("searchQuery", "");
  const [filterBranch, setFilterBranch] = useWorkState("filterBranch", () => requestedBranch() ?? "all");
  const [filterStatus, setFilterStatus] = useWorkState("filterStatus", "all");
  const [teachers, setTeachers] = useState<TeacherRow[]>([]);
  const [branches, setBranches] = useState<TeacherBranch[]>([]);
  const [manageableBranches, setManageableBranches] = useState<Set<string>>(() => new Set());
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
      classes: "الحلقات",
      finance: "المالية",
      settings: "الإعدادات",
      logout: "تسجيل الخروج",
      comingSoon: "قريبًا",
      addTeacher: "إضافة معلم",
      search: "البحث بالاسم أو الهاتف أو البريد أو التخصص...",
      allBranches: "جميع الفروع",
      allStatuses: "جميع الحالات",
      name: "الاسم الكامل",
      gender: "الجنس",
      branch: "الفرع",
      phone: "الهاتف",
      specialization: "التخصص",
      hireDate: "تاريخ التوظيف",
      status: "الحالة",
      unavailable: "غير متاح",
      noValue: "—",
      loading: "جارٍ تحميل قائمة المعلمين...",
      loadError: "تعذر تحميل قائمة المعلمين حاليًا.",
      retry: "إعادة المحاولة",
      empty: "لم تتم إضافة أي معلم بعد.",
      noResults: "لا توجد نتائج بحث مطابقة.",
      openDetails: "عرض بيانات المعلم",
      editTeacher: "تعديل المعلم",
      actions: "الإجراءات",
    },
    en: {
      dashboard: "Dashboard",
      school: "Quran School",
      students: "Students",
      teachers: "Teachers",
      classes: "Classes",
      finance: "Finance",
      settings: "Settings",
      logout: "Sign Out",
      comingSoon: "Coming soon",
      addTeacher: "Add Teacher",
      search: "Search by name, phone, email, or specialization...",
      allBranches: "All Branches",
      allStatuses: "All Statuses",
      name: "Full name",
      gender: "Gender",
      branch: "Branch",
      phone: "Phone",
      specialization: "Specialization",
      hireDate: "Hire date",
      status: "Status",
      unavailable: "Unavailable",
      noValue: "—",
      loading: "Loading teachers...",
      loadError: "Teachers could not be loaded right now.",
      retry: "Try again",
      empty: "No teachers have been added yet.",
      noResults: "No matching search results.",
      openDetails: "View teacher details",
      editTeacher: "Edit teacher",
      actions: "Actions",
    },
  };
  const t = content[language];

  const loadTeachers = useCallback(async () => {
    if (!school?.id) {
      setIsLoading(false);
      setHasLoadError(true);
      return;
    }

    setIsLoading(true);
    setHasLoadError(false);

    try {
      const [teacherRows, allBranchRows] = await Promise.all([
        fetchSchoolTeachers(school.id),
        fetchTeacherBranches(school.id),
      ]);
      const branchRows = await scopeBranches(school.id, allBranchRows, "teachers");
      const visibleIds = new Set(branchRows.map(branch => branch.id));
      const scopedRows = teacherRows.filter(row => visibleIds.has(row.branch_id));
      setFilterBranch(previous => chooseBranch(branchRows, requestedBranch(), previous, isSchoolAdmin || !activeRoleCodes.includes("branch_manager")));

      const manageable = await fetchTeacherManageableBranchIds(school.id, branchRows.map(branch => branch.id));
      setTeachers(scopedRows);
      setBranches(branchRows);
      setManageableBranches(manageable);
    } catch {
      setHasLoadError(true);
    } finally {
      setIsLoading(false);
    }
  }, [school?.id, isSchoolAdmin, activeRoleCodes.includes("branch_manager")]);

  useEffect(() => {
    void loadTeachers();
  }, [loadTeachers]);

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

  const filteredTeachers = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase();

    return teachers.filter(teacher => {
      const searchable = [
        teacher.first_name,
        teacher.last_name,
        teacher.phone ?? "",
        teacher.email ?? "",
        teacher.specialization ?? "",
      ]
        .join(" ")
        .toLocaleLowerCase();
      const matchesSearch = query === "" || searchable.includes(query);
      const matchesBranch =
        filterBranch === "all" || teacher.branch_id === filterBranch;
      const matchesStatus =
        filterStatus === "all" || teacher.status === filterStatus;

      return matchesSearch && matchesBranch && matchesStatus;
    });
  }, [filterBranch, filterStatus, searchQuery, teachers]);

  const getStatusBadge = (status: TeacherStatus) => {
    const styles: Record<TeacherStatus, string> = {
      active: "bg-[#0B4738]/10 text-[#0B4738] border-[#0B4738]/20",
      inactive: "bg-amber-50 text-amber-700 border-amber-200",
      on_leave: "bg-blue-50 text-blue-700 border-blue-200",
      archived: "bg-gray-100 text-gray-700 border-gray-200",
    };
    return styles[status];
  };

  const formatDate = (value: string) => {
    const date = new Date(`${value}T00:00:00`);
    if (Number.isNaN(date.getTime())) return t.noValue;
    return new Intl.DateTimeFormat(language === "ar" ? "ar-DZ-u-nu-latn" : "en-GB").format(
      date
    );
  };

  const SidebarContent = ({ showLabels }: { showLabels: boolean }) => (
    <>
      <div className="p-5 border-b border-white/10">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 shrink-0 rounded-lg flex items-center justify-center bg-[#C8A26A]">
            <span className="text-lg font-bold text-[#0B4738]">ق</span>
          </div>
          {showLabels && (
            <span className="text-white font-semibold text-sm line-clamp-2">
              {school?.name ?? t.school}
            </span>
          )}
        </div>
      </div>
      <nav className="flex-1 p-3 space-y-1">
        {menuItems.map(item => {
          const itemContent = (
            <>
              <item.icon size={20} className="shrink-0" />
              {showLabels && (
                <>
                  <span className="text-sm font-medium">{item.label}</span>
                  {item.badge && (
                    <span className="ms-auto rounded-full bg-white/10 px-2 py-0.5 text-[10px] text-white/70">
                      {item.badge}
                    </span>
                  )}
                </>
              )}
            </>
          );

          if (!item.path) {
            return (
              <div
                key={item.label}
                className="flex cursor-not-allowed items-center gap-3 rounded-lg px-4 py-3 text-white/45"
                aria-disabled="true"
              >
                {itemContent}
              </div>
            );
          }

          return (
            <a
              key={item.label}
              href={item.path}
              onClick={event => {
                event.preventDefault();
                setLocation(item.path);
                setMobileSidebarOpen(false);
              }}
              className={`flex items-center gap-3 rounded-lg px-4 py-3 transition-all duration-200 ${
                item.path === "/teachers"
                  ? "bg-white/15 text-white"
                  : "text-white/80 hover:bg-white/10 hover:text-white"
              }`}
            >
              {itemContent}
            </a>
          );
        })}
      </nav>
      <div className="p-3 border-t border-white/10">
        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center gap-3 px-4 py-3 rounded-lg text-white/70 hover:bg-red-500/20 hover:text-white transition-all duration-200"
        >
          <LogOut size={20} className="shrink-0" />
          {showLabels && <span className="text-sm font-medium">{t.logout}</span>}
        </button>
      </div>
    </>
  );

  const renderLoadedContent = () => {
    if (teachers.length === 0) {
      return (
        <Card className="p-10 text-center text-gray-500 border border-gray-100">
          {t.empty}
        </Card>
      );
    }

    return (
      <>
        <Card className="p-4 border border-gray-100">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div className="relative">
              <Search
                className="absolute start-3 top-1/2 -translate-y-1/2 text-gray-400"
                size={18}
              />
              <Input
                placeholder={t.search}
                value={searchQuery}
                onChange={event => setSearchQuery(event.target.value)}
                className="ps-10 h-10"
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
                  {translateTeacherStatus(status, language)}
                </option>
              ))}
            </select>
          </div>
        </Card>

        <Card className="hidden md:block border border-gray-100 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200">
                  {[
                    t.name,
                    t.gender,
                    t.branch,
                    t.phone,
                    t.specialization,
                    t.hireDate,
                    t.status,
                    t.actions,
                  ].map(heading => (
                    <th
                      key={heading}
                      className="text-start px-4 py-3 text-xs font-semibold text-gray-500 uppercase"
                    >
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filteredTeachers.length > 0 ? (
                  filteredTeachers.map(teacher => (
                    <tr
                      key={teacher.id}
                      onClick={() => setLocation(`/teachers/${teacher.id}`)}
                      className="cursor-pointer border-b border-gray-100 transition-colors hover:bg-gray-50/70"
                    >
                      <td className="px-4 py-3 font-medium text-[#2C3E50] text-sm">
                        <button
                          type="button"
                          aria-label={`${t.openDetails}: ${teacher.first_name} ${teacher.last_name}`}
                          className="text-start font-medium underline-offset-4 hover:text-[#17663B] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F855A]"
                          onClick={() => setLocation(`/teachers/${teacher.id}`)}
                        >
                          {teacher.first_name} {teacher.last_name}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-sm text-gray-600">
                        {translateTeacherGender(teacher.gender, language)}
                      </td>
                      <td className="px-4 py-3 text-sm text-gray-600">
                        {branchNames.get(teacher.branch_id) ?? t.unavailable}
                      </td>
                      <td className="px-4 py-3 text-sm text-gray-600" dir="ltr">
                        {teacher.phone ?? t.noValue}
                      </td>
                      <td className="px-4 py-3 text-sm text-gray-600">
                        {teacher.specialization ?? t.noValue}
                      </td>
                      <td className="px-4 py-3 text-sm text-gray-600">
                        {formatDate(teacher.hire_date)}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex px-2.5 py-1 rounded-full text-xs font-medium border ${getStatusBadge(teacher.status)}`}
                        >
                          {translateTeacherStatus(teacher.status, language)}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {manageableBranches.has(teacher.branch_id) && <Button type="button" size="sm" variant="outline" aria-label={`${t.editTeacher}: ${teacher.first_name} ${teacher.last_name}`} onClick={event => { event.stopPropagation(); setLocation(`/teachers/${teacher.id}/edit`); }}><Pencil size={14} />{t.editTeacher}</Button>}
                        {school?.id && (isSchoolAdmin || activeRoleCodes.includes("branch_manager")) && manageableBranches.has(teacher.branch_id) && <SafeEntityDeleteButton schoolId={school.id} kind="teacher" entityId={teacher.id} name={teacher.first_name+" "+teacher.last_name} onDeleted={()=>void loadTeachers()} />}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-gray-500">
                      {t.noResults}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>

        <div className="md:hidden space-y-3">
          {filteredTeachers.length > 0 ? (
            filteredTeachers.map(teacher => (
              <Card
                key={teacher.id}
                role="link"
                tabIndex={0}
                aria-label={`${t.openDetails}: ${teacher.first_name} ${teacher.last_name}`}
                onClick={() => setLocation(`/teachers/${teacher.id}`)}
                onKeyDown={event => {
                  if (event.target !== event.currentTarget) return;
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    setLocation(`/teachers/${teacher.id}`);
                  }
                }}
                className="cursor-pointer border border-gray-100 p-4 transition hover:border-[#CDE4D2] hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F855A]"
              >
                <div className="flex items-start justify-between gap-3 mb-3">
                  <div>
                    <p className="font-semibold text-[#2C3E50]">
                      {teacher.first_name} {teacher.last_name}
                    </p>
                    <p className="mt-1 text-xs text-gray-500">
                      {translateTeacherGender(teacher.gender, language)}
                    </p>
                  </div>
                  <span
                    className={`inline-flex px-2.5 py-1 rounded-full text-xs font-medium border ${getStatusBadge(teacher.status)}`}
                  >
                    {translateTeacherStatus(teacher.status, language)}
                  </span>
                </div>
                <dl className="grid grid-cols-1 gap-2 text-sm text-gray-600">
                  <div>
                    <dt className="inline text-gray-400">{t.branch}: </dt>
                    <dd className="inline">
                      {branchNames.get(teacher.branch_id) ?? t.unavailable}
                    </dd>
                  </div>
                  <div>
                    <dt className="inline text-gray-400">{t.phone}: </dt>
                    <dd className="inline" dir="ltr">
                      {teacher.phone ?? t.noValue}
                    </dd>
                  </div>
                  <div>
                    <dt className="inline text-gray-400">{t.specialization}: </dt>
                    <dd className="inline">
                      {teacher.specialization ?? t.noValue}
                    </dd>
                  </div>
                  <div>
                    <dt className="inline text-gray-400">{t.hireDate}: </dt>
                    <dd className="inline">{formatDate(teacher.hire_date)}</dd>
                  </div>
                </dl>
                {manageableBranches.has(teacher.branch_id) && <Button type="button" variant="outline" className="mt-4 min-h-11" aria-label={`${t.editTeacher}: ${teacher.first_name} ${teacher.last_name}`} onClick={event => { event.stopPropagation(); setLocation(`/teachers/${teacher.id}/edit`); }}><Pencil size={15} />{t.editTeacher}</Button>}
                {school?.id && (isSchoolAdmin || activeRoleCodes.includes("branch_manager")) && manageableBranches.has(teacher.branch_id) && <SafeEntityDeleteButton schoolId={school.id} kind="teacher" entityId={teacher.id} name={teacher.first_name+" "+teacher.last_name} onDeleted={()=>void loadTeachers()} />}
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
        <SidebarContent showLabels={sidebarOpen} />
      </aside>

      {mobileSidebarOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div
            className="absolute inset-0 bg-black/50"
            onClick={() => setMobileSidebarOpen(false)}
          />
          <aside
            className="absolute top-0 right-0 bottom-0 w-72 flex flex-col shadow-xl"
            style={{ backgroundColor: "#0B4738" }}
          >
            <SidebarContent showLabels />
          </aside>
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-white border-b border-gray-200 px-4 md:px-6 py-4 flex items-center justify-between shadow-sm">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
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
            <h2 className="text-lg font-semibold text-[#2C3E50] hidden sm:block truncate">
              {school?.name ?? t.school}
            </h2>
          </div>
        </header>

        <main className="flex-1 overflow-auto p-4 md:p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold text-[#2C3E50]">{t.teachers}</h1>
              <p className="mt-1 text-sm text-gray-500">{school?.name ?? t.school}</p>
            </div>
            {(filterBranch === "all" ? manageableBranches.size > 0 : manageableBranches.has(filterBranch)) && <Button
              type="button"
              onClick={() => setLocation(branchUrl("/teachers/new", filterBranch))}
              className="flex items-center gap-2 text-white font-medium rounded-xl shadow-md hover:shadow-lg transition-all active:scale-[0.97]"
              style={{ backgroundColor: "#0B4738" }}
            >
              <Plus size={18} />
              {t.addTeacher}
            </Button>}
          </div>

          {isLoading ? (
            <Card className="p-10 text-center text-gray-500 border border-gray-100">
              <RefreshCw className="mx-auto mb-3 animate-spin" size={24} />
              {t.loading}
            </Card>
          ) : hasLoadError ? (
            <Card className="p-10 text-center border border-red-100" role="alert">
              <p className="text-red-700 mb-4">{t.loadError}</p>
              <Button type="button" variant="outline" onClick={() => void loadTeachers()}>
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

export default TeachersList;
