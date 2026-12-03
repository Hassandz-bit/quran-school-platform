import { type ReactNode, useEffect, useState } from "react";
import { Bell, BookOpenCheck, CalendarCheck2, CircleDollarSign, GraduationCap, Home, LayoutDashboard, LogOut, Menu, PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen, X } from "lucide-react";
import { useLocation } from "wouter";
import PreferencesDialog from "@/components/PreferencesDialog";
import { useAuth } from "@/contexts/AuthContext";
import { useLocale } from "@/contexts/LocaleContext";
import { fetchUnreadNotificationCount } from "@/lib/notifications";
import { ParentNavigationContext, type ParentSection } from "./ParentNavigationContext";

const SECTION_KEY = "quranos:parent-section";
const STUDENT_KEY = "quranos:parent-student";
const SIDEBAR_KEY = "quranos:parent-sidebar-expanded";
const sections = [
  { id: "today", label: "محصلة اليوم", icon: LayoutDashboard },
  { id: "attendance", label: "الحضور والغيابات", icon: CalendarCheck2 },
  { id: "quran", label: "الحفظ والمراجعة", icon: BookOpenCheck },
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
  const [location, setLocation] = useLocation();
  const { signOut, profile, user } = useAuth();
  const { direction, currency, t } = useLocale();
  const [section, setSectionState] = useState<ParentSection>(() => {
    const stored = readStorage(sessionStorage, SECTION_KEY, "today");
    return sections.find(item => item.id === stored)?.id ?? "today";
  });
  const [lastStudentId, setLastStudentId] = useState(() => readStorage(sessionStorage, STUDENT_KEY, ""));
  const [expanded, setExpanded] = useState(() => readStorage(localStorage, SIDEBAR_KEY, "true") !== "false");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const currentStudentId = studentFromPath(location);
  const selectedStudentId = currentStudentId || lastStudentId;
  const CollapseIcon = direction === "rtl" ? PanelRightClose : PanelLeftClose;
  const ExpandIcon = direction === "rtl" ? PanelRightOpen : PanelLeftOpen;

  useEffect(() => {
    if (!currentStudentId) return;
    setLastStudentId(currentStudentId);
    writeStorage(sessionStorage, STUDENT_KEY, currentStudentId);
  }, [currentStudentId]);

  useEffect(() => {
    let active = true;
    void fetchUnreadNotificationCount("guardian")
      .then(count => { if (active) setUnreadCount(count); })
      .catch(() => { if (active) setUnreadCount(0); });
    return () => { active = false; };
  }, [location]);

  useEffect(() => {
    if (!drawerOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setDrawerOpen(false); };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [drawerOpen]);

  const setSection = (next: ParentSection) => {
    setSectionState(next);
    writeStorage(sessionStorage, SECTION_KEY, next);
  };
  const toggleExpanded = () => {
    setExpanded(value => {
      writeStorage(localStorage, SIDEBAR_KEY, String(!value));
      return !value;
    });
  };
  const navigate = (path: string) => {
    setDrawerOpen(false);
    setLocation(path);
  };
  const openSection = (next: ParentSection) => {
    setSection(next);
    setDrawerOpen(false);
    if (selectedStudentId && currentStudentId !== selectedStudentId) {
      setLocation(`/parent/students/${encodeURIComponent(selectedStudentId)}`);
    }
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
      className={`flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-start text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${compact ? "justify-center" : ""} ${active ? "bg-white text-[#0F5132] shadow-sm" : "text-white/80 hover:bg-white/10 hover:text-white"}`}>
      <Icon size={19} className="shrink-0" aria-hidden="true" />
      {!compact && <span className="min-w-0 flex-1 truncate">{label}</span>}
      {badge && <span className="flex min-w-5 items-center justify-center rounded-full bg-[#E3B854] px-1 text-[10px] font-bold leading-5 text-[#173B2D]">{badge > 99 ? "99+" : badge}</span>}
    </button>
  );
  const navigation = (compact: boolean) => <nav aria-label="أقسام بوابة ولي الأمر" className="space-y-1">
    {navButton(t("parent.children"), Home, location === "/parent", () => navigate("/parent"), compact)}
    {selectedStudentId && <>
      {!compact && <p className="px-3 pb-1 pt-5 text-[11px] font-bold text-[#D7C78A]">ملف الابن</p>}
      {compact && <div className="my-3 border-t border-white/20" />}
      {sections.map(item => navButton(item.label, item.icon, Boolean(currentStudentId) && section === item.id, () => openSection(item.id), compact))}
    </>}
    <div className="my-3 border-t border-white/20" />
    {navButton(t("parent.notifications"), Bell, location === "/parent/notifications", () => navigate("/parent/notifications"), compact, unreadCount)}
  </nav>;

  return <ParentNavigationContext.Provider value={{ section, setSection }}>
    <div className="min-h-screen overflow-x-clip bg-[#F7F5EF] text-[#173B2D]" dir={direction}>
      <aside className={`fixed inset-y-0 z-30 hidden flex-col bg-[#0F5132] px-3 py-5 shadow-[0_0_30px_rgba(15,81,50,0.14)] transition-[width] duration-200 md:flex ${direction === "rtl" ? "right-0" : "left-0"} ${expanded ? "w-64" : "w-20"}`}>
        <div className={`mb-7 flex items-center gap-3 px-1 ${expanded ? "justify-between" : "flex-col"}`}>
          <button type="button" onClick={() => navigate("/parent")} aria-label={t("parent.title")} className="flex min-w-0 items-center gap-3 text-start text-white">
            <img src="/pwa-icon-192.svg" alt="" className="size-11 shrink-0 rounded-xl bg-white/10 object-cover ring-1 ring-white/20" />
            {expanded && <span className="truncate text-sm font-extrabold">{t("parent.title")}</span>}
          </button>
          <button type="button" onClick={toggleExpanded} aria-label={expanded ? "طي الشريط الجانبي" : "توسيع الشريط الجانبي"} className="grid size-9 shrink-0 place-items-center rounded-xl text-white/75 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white">
            {expanded ? <CollapseIcon size={18} /> : <ExpandIcon size={18} />}
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">{navigation(!expanded)}</div>
        <button type="button" onClick={() => void handleSignOut()} disabled={isSigningOut} aria-label={!expanded ? t("shell.signOut") : undefined} title={!expanded ? t("shell.signOut") : undefined} className={`mt-4 flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-semibold text-white/75 hover:bg-red-400/15 hover:text-white ${!expanded ? "justify-center" : ""}`}>
          <LogOut size={19} aria-hidden="true" />{expanded && <span>{t("shell.signOut")}</span>}
        </button>
      </aside>
      <div className={`min-w-0 transition-[margin] duration-200 ${direction === "rtl" ? expanded ? "md:mr-64" : "md:mr-20" : expanded ? "md:ml-64" : "md:ml-20"}`}>
        <header className="sticky top-0 z-20 flex min-h-16 items-center justify-between gap-3 border-b border-[#E2E9E3] bg-[#FDFEFA]/95 px-4 backdrop-blur md:px-7">
          <div className="flex min-w-0 items-center gap-3">
            <button type="button" onClick={() => setDrawerOpen(true)} aria-label="فتح قائمة بوابة ولي الأمر" className="grid size-11 shrink-0 place-items-center rounded-xl text-[#244E3B] hover:bg-[#EAF3EC] md:hidden"><Menu size={21} /></button>
            <div className="min-w-0">
              <p className="truncate text-sm font-extrabold">{t("parent.title")}</p>
              <p className="truncate text-[11px] text-[#718377]">{profile?.full_name?.trim() || user?.email || t("shell.account")}</p>
            </div>
          </div>
          <div className="flex items-center gap-1"><PreferencesDialog /><span className="hidden rounded-full bg-[#F3E8C6] px-3 py-1 text-xs font-extrabold text-[#0F5132] sm:inline" dir="ltr">Quran<span className="text-[#B28820]">OS</span></span></div>
        </header>
        <main className="min-w-0 px-4 py-5 sm:px-6 md:px-8 md:py-7"><div key={currency} className="mx-auto w-full max-w-7xl">{children}</div></main>
      </div>
      {drawerOpen && <div className="fixed inset-0 z-50 md:hidden" role="presentation">
        <button type="button" onClick={() => setDrawerOpen(false)} aria-label="إغلاق قائمة بوابة ولي الأمر" className="absolute inset-0 w-full bg-[#10261D]/50" />
        <aside role="dialog" aria-modal="true" aria-label="قائمة بوابة ولي الأمر" className={`absolute inset-y-0 flex w-[min(20rem,86vw)] flex-col bg-[#0F5132] p-4 shadow-2xl ${direction === "rtl" ? "right-0" : "left-0"}`}>
          <div className="mb-7 flex items-center justify-between gap-3">
            <span className="flex items-center gap-3 text-sm font-extrabold text-white"><img src="/pwa-icon-192.svg" alt="" className="size-10 rounded-xl" />{t("parent.title")}</span>
            <button type="button" onClick={() => setDrawerOpen(false)} aria-label="إغلاق القائمة" className="grid size-10 place-items-center rounded-xl text-white hover:bg-white/10"><X size={20} /></button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">{navigation(false)}</div>
          <button type="button" onClick={() => void handleSignOut()} disabled={isSigningOut} className="mt-4 flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-semibold text-white/80 hover:bg-red-400/15"><LogOut size={19} />{t("shell.signOut")}</button>
        </aside>
      </div>}
    </div>
  </ParentNavigationContext.Provider>;
}
