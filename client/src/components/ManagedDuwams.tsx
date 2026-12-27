import SafeEntityDeleteButton from "@/components/SafeEntityDeleteButton";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useLocale } from "@/contexts/LocaleContext";
import { assignClassToDuwam, createBranchDuwam, fetchBranchDuwams, updateBranchDuwam, DUWAM_STUDY_DAYS, type Duwam, type DuwamStudyDay } from "@/lib/duwams";
import { fetchCategories, saveCategory, type ClassCategory } from "@/lib/class-hierarchy";
import { addSchoolBranch, type ClassBranch, type ClassRow } from "@/lib/classes";

const DAY_LABELS: Record<DuwamStudyDay, string> = {
  sunday: "الأحد", monday: "الإثنين", tuesday: "الثلاثاء", wednesday: "الأربعاء",
  thursday: "الخميس", friday: "الجمعة", saturday: "السبت",
};
const emptyForm = { name: "", categoryId: "", studyDays: ["sunday", "tuesday", "thursday"] as DuwamStudyDay[], startTime: "16:00", endTime: "18:00" };

export default function ManagedDuwams({ schoolId, branches, classes, onBranchesChanged }: { schoolId: string; branches: ClassBranch[]; classes: ClassRow[]; onBranchesChanged?: () => void }) {
  const { locale } = useLocale();
  const [branchId, setBranchId] = useState(() => branches.length === 1 ? branches[0].id : "");
  const [items, setItems] = useState<Duwam[]>([]);
  const [categories, setCategories] = useState<ClassCategory[]>([]);
  const [categoryUnavailable, setCategoryUnavailable] = useState(false);
  const [categoryName, setCategoryName] = useState("");
  const [categoryEditing, setCategoryEditing] = useState<string | undefined>();
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [categoryBusy, setCategoryBusy] = useState(false);
  const loadVersion = useRef(0);
  const [form, setForm] = useState(emptyForm);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [canManage, setCanManage] = useState(false);
  const [canManageBranches, setCanManageBranches] = useState(false);
  const [branchName, setBranchName] = useState("");
  const [branchCode, setBranchCode] = useState("");
  const [branchBusy, setBranchBusy] = useState(false);
  const ar = locale === "ar";
  const branchClasses = useMemo(() => classes.filter(item => item.branch_id === branchId), [classes, branchId]);

  const load = useCallback(async () => {
    const version = ++loadVersion.current;
    if (!schoolId || !branchId) { setItems([]); setCategories([]); setCanManage(false); return; }
    try {
      const { getSupabaseClient } = await import("@/lib/supabase");
      const { data, error } = await getSupabaseClient().rpc("has_branch_permission", {
        target_school_id: schoolId, target_branch_id: branchId, target_permission_code: "classes.manage",
      });
      if (error) throw error;
      const [nextItems, nextCategories] = await Promise.all([fetchBranchDuwams(schoolId, branchId), fetchCategories(schoolId, branchId).catch(() => null)]);
      if (version !== loadVersion.current) return;
      setCanManage(data === true);
      setItems(nextItems); setCategories(nextCategories ?? []); setCategoryUnavailable(nextCategories === null);
    } catch (error) {
      if (version !== loadVersion.current) return;
      setCategories([]);
      toast.error(ar ? "تعذر تحميل الدوامات أو التحقق من الصلاحية." : "Could not load duwams or verify permissions.");
      setItems([]);
      setCanManage(false);
    }
  }, [schoolId, branchId, ar]);

  useEffect(() => { setCanManage(false); setItems([]); setCategories([]); setForm(emptyForm); setEditing(null); setCategoryName(""); setCategoryEditing(undefined); setCategoryFilter("all"); void load(); return () => {loadVersion.current += 1;}; }, [load]);
  const handleCategorySave = async () => {
    if (!canManage || !branchId || categoryBusy || categoryUnavailable) return;
    setCategoryBusy(true);
    try { const category = await saveCategory(schoolId, branchId, categoryName, categoryEditing); setCategoryName(""); setCategoryEditing(undefined); setForm(current => ({...current, categoryId: category.id})); await load(); toast.success(ar ? "تم حفظ الفئة." : "Category saved."); }
    catch { toast.error(ar ? "تعذر حفظ الفئة. تحقق من الاسم والصلاحيات." : "Could not save category. Check name and permissions."); }
    finally {setCategoryBusy(false);}
  };

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const { getSupabaseClient } = await import("@/lib/supabase");
        const { data, error } = await getSupabaseClient().rpc("has_school_permission", {
          target_school_id: schoolId, target_permission_code: "branches.manage",
        });
        if (error) throw error;
        if (active) setCanManageBranches(data === true);
      } catch { if (active) setCanManageBranches(false); }
    })();
    return () => { active = false; };
  }, [schoolId]);

  const saveBranch = async () => {
    setBranchBusy(true);
    try {
      const created = await addSchoolBranch(schoolId, { name: branchName, code: branchCode });
      setBranchName(""); setBranchCode(""); setBranchId(created.id);
      toast.success(ar ? "تمت إضافة الفرع بنجاح." : "Branch added successfully.");
      onBranchesChanged?.();
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const message = code === "branch_permission_required" ? (ar ? "ليست لديك صلاحية إضافة الفروع." : "You cannot add branches.")
        : code === "branch_name_invalid" ? (ar ? "اسم الفرع يجب أن يتكون من حرفين إلى 150 حرفًا." : "Branch name must be 2–150 characters.")
        : code === "branch_code_invalid" ? (ar ? "رمز الفرع يقبل الحروف الإنجليزية والأرقام والشرطة فقط." : "Branch code may contain uppercase letters, numbers, _ and - only.")
        : (ar ? "تعذرت إضافة الفرع. قد يكون رمز الفرع مستخدمًا من قبل." : "Could not add branch. The code may already be in use.");
      toast.error(message);
    } finally { setBranchBusy(false); }
  };

  const reset = () => { setForm(emptyForm); setEditing(null); };
  const save = async () => {
    if (!branchId) return;
    setBusy(true);
    try {
      const input = {...form, categoryId: categoryUnavailable ? undefined : form.categoryId};
      if (editing) await updateBranchDuwam(schoolId, branchId, editing, input);
      else await createBranchDuwam(schoolId, branchId, input);
      toast.success(ar ? "تم حفظ الدوام." : "Duwam saved.");
      reset(); await load();
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      toast.error(message === "duwam_permission_required" ? (ar ? "ليست لديك صلاحية إدارة هذا الفرع." : "You cannot manage this branch.") : ar ? "تعذر حفظ الدوام. تحقق من الاسم والأيام والتوقيت." : "Could not save duwam. Check name, days and times.");
    } finally { setBusy(false); }
  };
  const toggleDay = (day: DuwamStudyDay) => setForm(current => ({
    ...current, studyDays: current.studyDays.includes(day) ? current.studyDays.filter(value => value !== day) : [...current.studyDays, day],
  }));
  const assign = async (classId: string, duwamId: string) => {
    setBusy(true);
    try {
      await assignClassToDuwam(schoolId, branchId, classId, duwamId || null);
      toast.success(ar ? "تم تحديث ربط الحلقة." : "Class assignment updated.");
      await load();
    } catch { toast.error(ar ? "تعذر ربط الحلقة بهذا الدوام." : "Could not assign class."); }
    finally { setBusy(false); }
  };
  const edit = (item: Duwam) => {
    setEditing(item.id);
    setForm({ name: item.name, categoryId: item.categoryId ?? "", studyDays: item.studyDays, startTime: item.startTime, endTime: item.endTime });
  };
  const disable = async (item: Duwam) => {
    setBusy(true);
    try {
      await updateBranchDuwam(schoolId, branchId, item.id, { name: item.name, categoryId: categoryUnavailable ? undefined : item.categoryId, studyDays: item.studyDays, startTime: item.startTime, endTime: item.endTime, status: "inactive" });
      toast.success(ar ? "تم تعطيل الدوام." : "Duwam disabled.");
      await load();
    } catch { toast.error(ar ? "تعذر تعطيل الدوام." : "Could not disable duwam."); }
    finally { setBusy(false); }
  };

  return <section className="space-y-4">
    <div><h2 className="text-lg font-bold text-[#173B2D]">{ar ? "إدارة الفروع والفئات والدوامات والحلقات" : "Manage branches, categories, schedules and classes"}</h2><p className="text-sm text-gray-500">{ar ? "أضف الفئة داخل الفرع، ثم الدوام داخل الفئة، ثم اربط الحلقات بالدوام." : "Add categories to a branch, create schedules in each category, and assign classes."}</p></div>
    {canManageBranches && <Card className="space-y-3 border border-[#DCE8E0] p-4">
      <div><h3 className="font-semibold text-[#173B2D]">{ar ? "إضافة فرع" : "Add branch"}</h3><p className="text-xs text-gray-500">{ar ? "أدخل اسمًا ورمزًا فريدًا للفرع داخل المدرسة." : "Enter a name and a unique code for this school branch."}</p></div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm">{ar ? "اسم الفرع" : "Branch name"}<Input value={branchName} onChange={event => setBranchName(event.target.value)} maxLength={150} placeholder={ar ? "مثال: فرع حي النصر" : "e.g. Al Nasr branch"} /></label>
        <label className="text-sm">{ar ? "رمز الفرع" : "Branch code"}<Input value={branchCode} onChange={event => setBranchCode(event.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ""))} maxLength={40} dir="ltr" placeholder="BRANCH-02" /></label>
      </div>
      <div><Button type="button" disabled={branchBusy || branchName.trim().length < 2 || !/^[A-Z0-9_-]{1,40}$/.test(branchCode)} onClick={() => void saveBranch()}>{branchBusy ? (ar ? "جارٍ الإضافة..." : "Adding...") : (ar ? "إضافة الفرع" : "Add branch")}</Button></div>
    </Card>}
    <Card className="space-y-3 border border-gray-100 p-4">
      <label className="block text-sm font-medium">{ar ? "الفرع" : "Branch"}
        <select className="mt-1 h-10 w-full rounded-md border border-gray-200 bg-white px-3" value={branchId} onChange={event => setBranchId(event.target.value)}>
          <option value="">{ar ? "اختر الفرع" : "Choose branch"}</option>
          {branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
        </select>
      </label>
      {branchId && !canManage && <p className="text-sm text-amber-700">{ar ? "العرض أو الإدارة غير متاحين دون صلاحية classes.manage." : "Management requires classes.manage permission."}</p>}
      {canManageBranches && branchId && branches.some(b=>b.id===branchId&&!b.is_main) && <div className="flex justify-end"><SafeEntityDeleteButton schoolId={schoolId} kind="branch" entityId={branchId} name={branches.find(b=>b.id===branchId)?.name??branchId} onDeleted={()=>{setBranchId("");onBranchesChanged?.();}} /></div>}
      {branchId && canManage && <>
        {categoryUnavailable ? <p role="status" className="text-sm text-amber-700">{ar ? "إدارة الفئات غير متاحة حاليًا. يمكنك متابعة إدارة الدوامات الحالية." : "Categories are currently unavailable. Existing schedules can still be managed."}</p> : <>
        <div className="rounded-xl border bg-[#F7FAF7] p-3 space-y-3"><h3 className="font-bold">{ar ? "إدارة الفئات" : "Manage categories"}</h3><div className="flex flex-wrap items-end gap-2"><label className="flex-1 min-w-[12rem] text-sm">{ar ? "اسم الفئة" : "Category name"}<Input value={categoryName} onChange={e=>setCategoryName(e.target.value)} maxLength={120}/></label><Button disabled={categoryBusy || categoryName.trim().length < 2} onClick={()=>void handleCategorySave()}>{categoryEditing ? (ar ? "حفظ التعديل" : "Save changes") : (ar ? "إضافة فئة" : "Add category")}</Button>{categoryEditing && <Button variant="outline" onClick={()=>{setCategoryEditing(undefined);setCategoryName("");}}>{ar?"إلغاء":"Cancel"}</Button>}</div><div className="flex flex-wrap gap-2">{categories.map(category=><Button key={category.id} size="sm" variant="outline" onClick={()=>{setCategoryEditing(category.id);setCategoryName(category.name);}}>{category.name} · {ar?"تعديل":"Edit"}</Button>)}</div></div>
        <label className="block text-sm font-semibold">{ar ? "فئة الدوام" : "Schedule category"}<select className="mt-1 h-10 w-full rounded-md border bg-white px-2" value={form.categoryId} onChange={e=>setForm(current=>({...current,categoryId:e.target.value}))}><option value="">{ar?"دون تصنيف":"Uncategorized"}</option>{categories.map(category=><option key={category.id} value={category.id}>{category.name}</option>)}</select></label></>}
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="text-sm">{ar ? "اسم الدوام" : "Duwam name"}<Input value={form.name} onChange={event => setForm(current => ({ ...current, name: event.target.value }))} maxLength={120} /></label>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-sm">{ar ? "من" : "Start"}<Input type="time" value={form.startTime} onChange={event => setForm(current => ({ ...current, startTime: event.target.value }))} /></label>
            <label className="text-sm">{ar ? "إلى" : "End"}<Input type="time" value={form.endTime} onChange={event => setForm(current => ({ ...current, endTime: event.target.value }))} /></label>
          </div>
        </div>
        <div className="flex flex-wrap gap-3">{DUWAM_STUDY_DAYS.map(day => <label key={day} className="flex items-center gap-1 text-sm"><input type="checkbox" checked={form.studyDays.includes(day)} onChange={() => toggleDay(day)} />{ar ? DAY_LABELS[day] : day}</label>)}</div>
        <div className="flex gap-2"><Button disabled={busy || !form.name.trim() || !form.studyDays.length || form.startTime >= form.endTime} onClick={() => void save()}>{editing ? (ar ? "حفظ التعديل" : "Save changes") : (ar ? "إنشاء دوام" : "Create duwam")}</Button>{editing && <Button variant="outline" onClick={reset}>{ar ? "إلغاء" : "Cancel"}</Button>}</div>
      </>}
    </Card>
    {branchId && <label className="block text-sm font-semibold">{ar?"تصفية الدوامات حسب الفئة":"Filter schedules by category"}<select className="mt-1 h-10 w-full rounded-md border bg-white px-2" value={categoryFilter} onChange={e=>setCategoryFilter(e.target.value)}><option value="all">{ar?"الكل":"All"}</option><option value="none">{ar?"دون تصنيف":"Uncategorized"}</option>{categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
    {branchId && items.filter(item=>categoryFilter==="all"||(item.categoryId??"none")===categoryFilter).map(item => <Card key={item.id} className="space-y-3 border border-[#DCE8E0] p-4">
      <div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="font-bold text-[#173B2D]">{item.name} {item.status === "inactive" && <span className="text-xs text-amber-700">({ar ? "معطل" : "Inactive"})</span>}</h3><p className="text-xs font-semibold text-[#17663B]">{categories.find(c=>c.id===item.categoryId)?.name ?? (ar?"دون تصنيف":"Uncategorized")}</p><p className="text-sm text-gray-500">{item.studyDays.map(day => ar ? DAY_LABELS[day] : day).join("، ")} · {item.startTime}–{item.endTime}</p><p className="text-xs text-gray-500">{item.classes.length} {ar ? "حلقة مرتبطة" : "assigned classes"}</p></div>{canManage && <div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => edit(item)}>{ar ? "تعديل" : "Edit"}</Button>{item.status === "active" && <Button size="sm" variant="outline" disabled={busy} onClick={() => void disable(item)}>{ar ? "تعطيل" : "Disable"}</Button>}</div>}</div>
      {canManage && <div className="grid gap-2 sm:grid-cols-2">{branchClasses.filter(classItem=>item.classes.some(c=>c.id===classItem.id)).map(classItem => <label key={classItem.id} className="flex items-center justify-between gap-2 rounded-md bg-gray-50 p-2 text-sm"><span>{classItem.name}</span><select disabled={busy || item.status !== "active"} className="max-w-40 rounded border border-gray-200 bg-white p-1" value={items.find(group => group.classes.some(c => c.id === classItem.id))?.id ?? ""} onChange={event => void assign(classItem.id, event.target.value)}><option value="">{ar ? "دون دوام" : "No duwam"}</option>{items.filter(group => group.status === "active").map(group => <option key={group.id} value={group.id}>{group.name}</option>)}</select></label>)}</div>}
    </Card>)}
    {branchId && canManage && <Card className="p-3 space-y-2"><h3 className="font-bold">{ar?"ربط الحلقات بالدوام":"Assign classes to schedules"}</h3>{branchClasses.filter(c=>!items.some(d=>d.classes.some(link=>link.id===c.id))).map(c=><label key={c.id} className="flex flex-wrap items-center justify-between gap-2 text-sm"><span>{c.name}</span><select className="rounded border bg-white p-2" value="" disabled={busy} onChange={e=>void assign(c.id,e.target.value)}><option value="">{ar?"دون دوام":"No schedule"}</option>{items.filter(d=>d.status==="active").map(d=><option key={d.id} value={d.id}>{categories.find(cat=>cat.id===d.categoryId)?.name??(ar?"دون تصنيف":"Uncategorized")} — {d.name}</option>)}</select></label>)}</Card>}
    {branchId && items.length === 0 && <p className="text-sm text-gray-500">{ar ? "لا توجد دوامات في هذا الفرع بعد." : "No duwams in this branch yet."}</p>}
  </section>;
}
