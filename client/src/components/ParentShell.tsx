import { useSidebarScroll } from "@/hooks/useSidebarScroll";
import { useRememberPage } from "@/contexts/WebWork";
import { type ReactNode, useEffect, useState } from "react";
import { Award, Bell, BookOpen, BookOpenCheck, Brain, ClipboardList, CalendarCheck2, Mic, Repeat, Star, CircleDollarSign, GraduationCap, Home, LayoutDashboard, LogOut, Menu, PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen, X } from "lucide-react";
import { isPaperWebAvailable } from "@/lib/paper-web-only";
import { useLocation,useSearch } from "wouter";
import { useOverlayHistory } from "@/hooks/useNavigationHistory";
import { readNavigationTab,navigationTabPath } from "@/lib/navigation-history";
import PreferencesDialog from "@/components/PreferencesDialog";
import { useAuth } from "@/contexts/AuthContext";
import { useLocale } from "@/contexts/LocaleContext";
import { usePortalNotifications } from "@/hooks/usePortalNotifications";
import PortalNotificationControls from "@/components/PortalNotificationControls";
import { fetchMyGuardianSchoolLogo, listMyGuardianStudents, type ParentStudent } from "@/lib/parent-portal";
import { getInstitutionLogoUrl } from "@/lib/institution-settings";
import SchoolIdentity from "./SchoolIdentity";
import PortalHeading from "./PortalHeading";
import {getParentWindowLabel,parentSectionLabels} from "@/lib/portal-heading";
import { ParentNavigationContext, type ParentSection } from "./ParentNavigationContext";

const STUDENT_KEY = "quranos:parent-student";
const SIDEBAR_KEY = "quranos:parent-sidebar-expanded";
const sections = [
  { id: "today", label: "محصلة اليوم", icon: LayoutDashboard },
  { id: "attendance", label: "الحضور والانضباط", icon: CalendarCheck2 },
  { id: "quran", label: "الملخص الذكي", icon: Brain },
  { id: "hifz", label: "حفظ الجديد", icon: BookOpen },
  { id: "recitation", label: "التسميع الجديد", icon: Mic },
  { id: "revision", label: "المراجعة", icon: Repeat },
  { id: "assessment", label: "التقييمات", icon: Star },
  { id: "quran-map", label: "خريطة التقييم القرآني", icon: BookOpenCheck },
  { id: "assignments", label: "التكليفات", icon: ClipboardList },
  { id: "school", label: "المسار الدراسي", icon: GraduationCap },
  { id: "finance", label: "المستحقات", icon: CircleDollarSign },
] as const;

function readStorage(storage: Storage, key: string, fallback: string) {
  try { return storage.getItem(key) ?? fallback; } catch { return fallback; }
}
function writeStorage(storage: Storage, key: string, value: string) {
  try { storage.setItem(key, value); } catch { /* Storage is optional. */ }
}
function studentFromPath(path: string) {
  const match = /^\/parent\/students\/([^/?]+)/.exec(path);
  return match ? decodeURIComponent(match[1]) : "";
}

export default function ParentShell({ children }: { children: ReactNode }) {
  useRememberPage();
  const [location, setLocation] = useLocation();
  const { signOut, profile, user, school } = useAuth();
  const { direction, currency, locale, t } = useLocale();
  const search=useSearch();
  const section=readNavigationTab<ParentSection>(search,sections.map(item=>item.id),"today");
  const [lastStudentId, setLastStudentId] = useState(() => readStorage(sessionStorage, STUDENT_KEY, ""));
  const [expanded, setExpanded] = useState(() => readStorage(localStorage, SIDEBAR_KEY, "true") !== "false");
  const [drawerOpen, setDrawerOpen] = useState(false);
  useOverlayHistory(drawerOpen,()=>setDrawerOpen(false));
  const [isSigningOut, setIsSigningOut] = useState(false);
  const alerts=usePortalNotifications(user?.id,undefined,"guardian",location);
  const unreadCount=alerts.unreadCount;
  const [linkedStudents, setLinkedStudents] = useState<ParentStudent[]>([]);
  const [guardianSchoolLogo, setGuardianSchoolLogo] = useState<{ schoolId: string; path: string | null } | null>(null);
  const currentStudentId = studentFromPath(location);
  const currentWindowLabel = getParentWindowLabel(location,section,locale);
  const sectionLabel = (id:ParentSection) => parentSectionLabels[id][locale==="ar"?0:1];
  const selectedStudentId = currentStudentId || (linkedStudents.some(item => item.studentId === lastStudentId) ? lastStudentId : linkedStudents.length === 1 ? linkedStudents[0].studentId : "");
  const sidebarScrollRef = useSidebarScroll("quranos:parent-sidebar-scroll", currentStudentId ? section : location);
  const selectedStudent = linkedStudents.find(item => item.studentId === selectedStudentId);
  const visibleSchool = selectedStudent ?? (linkedStudents.length && linkedStudents.every(item => item.schoolId === linkedStudents[0].schoolId) ? linkedStudents[0] : null);
  const schoolName = visibleSchool?.schoolName;
  const schoolLogoPath = school && visibleSchool?.schoolId === school.id
    ? school.logo_path
    : guardianSchoolLogo && guardianSchoolLogo.schoolId === visibleSchool?.schoolId ? guardianSchoolLogo.path : null;
  const schoolLogoUrl = getInstitutionLogoUrl(schoolLogoPath);
  const CollapseIcon = direction === "rtl" ? PanelRightClose : PanelLeftClose;
  const ExpandIcon = direction === "rtl" ? PanelRightOpen : PanelLeftOpen;

  useEffect(() => {
    if (!currentStudentId) return;
    setLastStudentId(currentStudentId);
    writeStorage(sessionStorage, STUDENT_KEY, currentStudentId);
  }, [currentStudentId]);

  useEffect(() => {
    let active = true;
    setLinkedStudents([]);
    void listMyGuardianStudents().then(students => {
      if (active) setLinkedStudents(students);
    }).catch(() => { if (active) setLinkedStudents([]); });
    return () => { active = false; };
  }, [user?.id]);

  useEffect(() => {
    let active = true;
    setGuardianSchoolLogo(null);
    if (!visibleSchool || visibleSchool.schoolId === school?.id) return () => { active = false; };
    void fetchMyGuardianSchoolLogo(visibleSchool.schoolId)
      .then(path => { if (active) setGuardianSchoolLogo({ schoolId: visibleSchool.schoolId, path }); })
      .catch(() => { if (active) setGuardianSchoolLogo(null); });
    return () => { active = false; };
  }, [user?.id, visibleSchool?.schoolId, school?.id]);

  useEffect(() => {
    if (!drawerOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setDrawerOpen(false); };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [drawerOpen]);

  const setSection = (next: ParentSection) => {
    if(currentStudentId&&section!==next)setLocation(navigationTabPath(location,window.location.search,next,window.location.hash));
  };
  const toggleExpanded = () => {
    setExpanded(value => {
      writeStorage(localStorage, SIDEBAR_KEY, String(!value));
      return !value;
    });
  };
  const navigate = (path: string) => {
    setDrawerOpen(false);
    if (path !== location || window.location.search || window.location.hash) setLocation(path);
  };
  const openSection = (next: ParentSection) => {
    setDrawerOpen(false);
    if (currentStudentId && section === next) return;
    window.scrollTo({ top: 0, behavior: "instant" });
    if (selectedStudentId && currentStudentId !== selectedStudentId) {
      setLocation(navigationTabPath(`/parent/students/${encodeURIComponent(selectedStudentId)}`,"",next));
    } else setSection(next);
  };
  const handleSignOut = async () => {
    setIsSigningOut(true);
    try {
      const { error } = await signOut();
      if (!error) setLocation("/login");
    } finally { setIsSigningOut(false); }
  };

  const navButton = (label: string, Icon: typeof Home, active: boolean, onClick: () => void, compact: boolean, badge?: number) => (
    <button key={label} type="button" onClick={onClick} aria-current={active ? "page" : undefined}
      aria-label={compact ? label : undefined} title={compact ? label : undefined}
      className={`relative flex min-h-12 w-full items-center gap-3 rounded-lg px-3 text-start text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${compact ? "justify-center" : ""} ${active ? "bg-white/15 text-white ring-1 ring-inset ring-white/15 before:absolute before:inset-y-2 before:start-0 before:w-1 before:rounded-full before:bg-[#E3B854]" : "text-white/80 hover:bg-white/10 hover:text-white"}`}>
      <Icon size={19} className="shrink-0" aria-hidden="true" />
      {!compact && <span className="min-w-0 flex-1 whitespace-normal break-words leading-snug">{label}</span>}
      {Boolean(badge) && <span className={`flex min-w-5 items-center justify-center rounded-full bg-[#E3B854] px-1 text-[10px] font-bold leading-5 text-[#173B2D] ${compact ? "absolute end-0 top-0" : ""}`}>{(badge ?? 0) > 99 ? "99+" : badge}</span>}
    </button>
  );
  const navigation = (compact: boolean) => <nav aria-label="أقسام بوابة ولي الأمر" className="space-y-1">
    {navButton(t("parent.children"), Home, location === "/parent", () => navigate("/parent"), compact)}
    {selectedStudentId && <>
      {!compact && <p className="px-3 pb-1 pt-5 text-[11px] font-bold text-[#D7C78A]">ملف الابن</p>}
      {compact && <div className="my-3 border-t border-white/20" />}
      {sections.map((item, index) => <div key={item.id}>
        {index === 2 && (!compact ? <p className="px-3 pb-1 pt-4 text-[11px] font-bold text-[#D7C78A]">المتابعة القرآنية</p> : <div className="my-2 border-t border-white/20" />)}
        {index === 9 && (!compact ? <p className="px-3 pb-1 pt-4 text-[11px] font-bold text-[#D7C78A]">المتابعة المدرسية</p> : <div className="my-2 border-t border-white/20" />)}
        {navButton(sectionLabel(item.id), item.icon, Boolean(currentStudentId) && section === item.id, () => openSection(item.id), compact)}
      </div>)}
    </>}
    <div className="my-3 border-t border-white/20" />
    {isPaperWebAvailable() && navButton(locale==="ar"?"شهادات أبنائي":"My children's certificates", Award, location === "/parent/excellence-certificates", () => navigate("/parent/excellence-certificates"), compact)}
    {navButton(t("parent.notifications"), Bell, location === "/parent/notifications", () => navigate("/parent/notifications"), compact, unreadCount)}
  </nav>;

  return <ParentNavigationContext.Provider value={{ section, setSection }}>
    <div className="qos-themed-shell min-h-screen overflow-x-clip bg-[#F7F5EF] text-[#173B2D]" dir={direction}>
      <header className="sticky top-0 z-40 flex min-h-20 py-1.5 md:h-20 md:py-1 items-center justify-between gap-1.5 border-b border-[#164F3B] bg-[#0B4738] px-2 text-white sm:px-5">
        <div className="flex min-w-0 flex-1 items-center gap-1 sm:gap-3">
          <button type="button" onClick={toggleExpanded} aria-expanded={expanded} aria-controls="parent-desktop-nav" aria-label={expanded ? "طي الشريط الجانبي" : "توسيع الشريط الجانبي"} className="hidden size-10 shrink-0 place-items-center rounded-lg text-white/90 hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white md:grid">
            {expanded ? <CollapseIcon size={22} /> : <ExpandIcon size={22} />}
          </button>
          <button type="button" onClick={() => setDrawerOpen(true)} aria-expanded={drawerOpen} aria-label="فتح قائمة بوابة ولي الأمر" className="grid size-10 shrink-0 place-items-center rounded-lg hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white md:hidden"><Menu size={22} /></button>
          <button type="button" onClick={() => navigate("/parent")} className="flex min-w-0 flex-1 flex-col items-start justify-center gap-0.5 text-start md:flex-row md:items-center md:gap-3">
            {schoolName ? <SchoolIdentity name={schoolName} logoUrl={schoolLogoUrl} size="sm" light className="w-full gap-1.5 md:w-auto md:max-w-[36vw]" /> : <img src="/quranos-emblem.svg?v=3d-2" alt="" className="size-8 shrink-0 object-contain md:size-10" />}
            <span className="min-w-0 max-w-full flex-1"><PortalHeading portal={t("parent.title")} windowLabel={currentWindowLabel} light/><span className="hidden truncate text-[10px] text-white/70 md:block">{profile?.full_name?.trim() || user?.email || t("shell.account")}</span></span>
          </button>
        </div>
        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          <PortalNotificationControls count={unreadCount} onOpen={()=>navigate("/parent/notifications")} soundEnabled={alerts.soundEnabled} toggleSound={alerts.toggleSound} soundAvailable={alerts.soundAvailable}/>
          <div className="rounded-lg bg-white text-[#173B2D]"><PreferencesDialog /></div>
          <span className="hidden border-s border-white/20 ps-3 text-sm font-extrabold sm:inline" dir="ltr">Quran<span className="text-[#E3B854]">OS</span></span>
        </div>
      </header>
      <aside id="parent-desktop-nav" className={`fixed bottom-0 top-20 z-30 hidden flex-col border-t border-white/5 bg-[#0B4738] px-2.5 py-5 transition-[width] duration-200 motion-reduce:transition-none md:flex ${direction === "rtl" ? "right-0" : "left-0"} ${expanded ? "w-64" : "w-20"}`}>
        <div ref={sidebarScrollRef} className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain [scrollbar-gutter:stable]">{navigation(!expanded)}</div>
        <div className="border-t border-white/15 pt-3">
          <button type="button" onClick={() => void handleSignOut()} disabled={isSigningOut} aria-label={t("shell.signOut")} title={!expanded ? t("shell.signOut") : undefined} className={`flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-sm font-semibold text-white/80 hover:bg-red-400/15 hover:text-white ${!expanded ? "justify-center" : ""}`}>
            <LogOut size={19} aria-hidden="true" />{expanded && <span>{t("shell.signOut")}</span>}
          </button>
        </div>
      </aside>
      <div className={`min-w-0 transition-[margin] duration-200 motion-reduce:transition-none ${direction === "rtl" ? expanded ? "md:mr-64" : "md:mr-20" : expanded ? "md:ml-64" : "md:ml-20"}`}>
        <main className="min-w-0 px-3 py-4 pb-[calc(7rem+env(safe-area-inset-bottom))] sm:px-6 md:px-8 md:py-7 md:pb-8"><div key={currency} className="mx-auto w-full max-w-7xl">{children}</div></main>
      </div>
      <nav aria-label="أقسام بوابة ولي الأمر" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 gap-1 border-t border-[#DFE8E0] bg-white px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] md:hidden">
        {([{id:"children",label:t("parent.children"),icon:Home,active:location==="/parent",action:()=>navigate("/parent")},{id:"today",label:sectionLabel("today"),icon:LayoutDashboard,active:Boolean(currentStudentId)&&section==="today",action:()=>selectedStudentId?openSection("today"):navigate("/parent")},{id:"notifications",label:t("parent.notifications"),icon:Bell,active:location==="/parent/notifications",action:()=>navigate("/parent/notifications")},{id:"more",label:t("shell.more"),icon:Menu,active:drawerOpen,action:()=>setDrawerOpen(true)}]).map(item=><button key={item.id} type="button" onClick={item.action} aria-current={item.active?"page":undefined} className={`flex min-h-12 min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg px-0.5 text-[11px] leading-tight font-bold ${item.active?"bg-[#E9F4EC] text-[#17663B]":"text-[#607368]"}`}><item.icon size={20} aria-hidden="true"/><span className="max-w-full whitespace-normal text-center break-words">{item.label}</span></button>)}
      </nav>
      {drawerOpen && <div className="fixed inset-0 z-50 md:hidden" role="presentation">
        <button type="button" onClick={() => setDrawerOpen(false)} aria-label="إغلاق قائمة بوابة ولي الأمر" className="absolute inset-0 w-full bg-[#10261D]/50" />
        <aside role="dialog" aria-modal="true" aria-label="قائمة بوابة ولي الأمر" className={`absolute inset-y-0 flex w-[min(20rem,86vw)] flex-col bg-[#0B4738] p-4 shadow-2xl ${direction === "rtl" ? "right-0" : "left-0"}`}>
          <div className="mb-3 flex items-center justify-between gap-3">
            <span className="flex min-w-0 items-center gap-3 text-sm font-extrabold text-white">{schoolName ? <SchoolIdentity name={schoolName} logoUrl={schoolLogoUrl} size="sm" light /> : <><img src="/quranos-emblem.svg?v=3d-2" alt="" className="size-10 shrink-0 object-contain" />{t("parent.title")}</>}</span>
            <button type="button" onClick={() => setDrawerOpen(false)} aria-label="إغلاق القائمة" className="grid size-10 shrink-0 place-items-center rounded-xl text-white hover:bg-white/10"><X size={20} /></button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{navigation(false)}</div>
          <button type="button" onClick={() => void handleSignOut()} disabled={isSigningOut} className="mt-4 flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-semibold text-white/80 hover:bg-red-400/15"><LogOut size={19} />{t("shell.signOut")}</button>
        </aside>
      </div>}
    </div>
  </ParentNavigationContext.Provider>;
}
