import { useEffect, useState } from "react";
import { useLocation, Redirect } from "wouter";
import { BookOpen, Building2, GraduationCap, Users, Plus, RefreshCw, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useAuth } from "@/contexts/AuthContext";
import { useLocale } from "@/contexts/LocaleContext";
import { getSupabaseClient } from "@/lib/supabase";
import { fetchMembersDirectory, type MembersDirectory } from "@/lib/members";
import { branchModules, branchUrl, countBranchRecords, fetchBranchWorkspace, type WorkspaceBranch, type BranchModule } from "@/lib/branch-workspace";

export default function BranchWorkspace() {
  const { school, user, session, loading, authorizationLoading, authorizationError, isSchoolAdmin, activeRoleCodes } = useAuth();
  const { locale, direction } = useLocale();
  const [, navigate] = useLocation();
  const [branches,setBranches] = useState<WorkspaceBranch[]>([]);
  const [selected,setSelected] = useState("");
  const [load,setLoad] = useState<"loading"|"ready"|"error">("loading");
  const [reload,setReload] = useState(0);
  const [counts,setCounts] = useState<Record<BranchModule,number|null>|null>(null);
  const [countError,setCountError] = useState(false);
  const [directory,setDirectory] = useState<MembersDirectory|null>(null);
  const [memberId,setMemberId] = useState("");
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState("");
  const allowed = isSchoolAdmin || activeRoleCodes.includes("branch_manager");
  const ar = locale === "ar";
  const branch = branches.find(b=>b.id===selected);
  const language = ar ? {title:"إدارة الفروع", choose:"اختر الفرع", main:"الفرع الرئيسي", noBranches:"لا توجد فروع متاحة", error:"تعذر تحميل الفروع. أعد المحاولة.", description:"كل فرع له سجلاته وصلاحياته ضمن المدرسة نفسها.", active:"نشط", assign:"تعيين مدير الفرع", member:"اختر عضوًا نشطًا", save:"تعيين المدير", success:"تم تعيين مدير الفرع.", failure:"تعذر تعيين المدير. تحقق من الصلاحيات.", current:"مديرو الفرع", none:"لا يوجد مدير معين لهذا الفرع", noCount:"تعذر تحميل الإحصائيات", addBranch:"إضافة فرع", students:"الطلاب", teachers:"المعلمون", classes:"الحلقات", new:"إضافة", open:"عرض السجلات"} :
  {title:"Branch management",choose:"Choose branch",main:"Main branch",noBranches:"No branches available",error:"Could not load branches. Try again.",description:"Each branch has its own records and permissions within the same school.",active:"Active",assign:"Assign branch manager",member:"Choose an active member",save:"Assign manager",success:"Branch manager assigned.",failure:"Could not assign manager. Check permissions.",current:"Branch managers",none:"No manager assigned to this branch",noCount:"Could not load statistics",addBranch:"Add branch",students:"Students",teachers:"Teachers",classes:"Classes",new:"Add",open:"View records"};
  useEffect(()=>{
    setBranches([]); setCounts(null); setDirectory(null); setLoad("loading"); setNotice("");
    if (!school?.id || !allowed || authorizationError) return;
    let active=true;
    void fetchBranchWorkspace(school.id).then(rows=>{
      if (!active) return;
      setBranches(rows);setSelected(previous=>rows.some(b=>b.id===previous)?previous:rows[0]?.id??"");setLoad("ready");
    }).catch(()=>{if(active)setLoad("error");});
    if(isSchoolAdmin) void (async()=>{
      const client=getSupabaseClient();
      const permission=await client.rpc("has_school_permission",{target_school_id:school.id,target_permission_code:"members.assign_roles"});
      if(permission.error||permission.data!==true)return;
      const result=await fetchMembersDirectory({schoolId:school.id,currentProfileId:user?.id??null,isSchoolAdmin:true},client);
      if(active)setDirectory(result);
    })().catch(()=>undefined);
    return()=>{active=false;};
  },[school?.id,user?.id,allowed,isSchoolAdmin,authorizationError,reload]);
  useEffect(()=>{
    setCounts(null);setCountError(false);setMemberId("");setNotice("");
    if(!school?.id||!branch)return;
    let active=true;
    void countBranchRecords(school.id,branch).then(value=>{if(active)setCounts(value);}).catch(()=>{if(active)setCountError(true);});
    return()=>{active=false;};
  },[school?.id,branch]);
  const managers=directory?.members.filter(m=>m.roles.some(r=>r.roleCode==="branch_manager"&&r.branchId===selected))??[];
  const candidates=directory?.members.filter(m=>m.profileStatus==="active"&&m.membershipStatus==="active"&&!managers.some(x=>x.membershipId===m.membershipId))??[];
  const assign=async()=>{
    if(!school?.id||!branch||!directory||!isSchoolAdmin||!candidates.some(m=>m.membershipId===memberId)||busy)return;
    setBusy(true);setNotice("");
    try {
      const client=getSupabaseClient();
      const permission=await client.rpc("has_school_permission",{target_school_id:school.id,target_permission_code:"members.assign_roles"});
      if(permission.error||permission.data!==true)throw Error("denied");
      const {data:role,error:roleError}=await client.from("roles").select("id").eq("school_id",school.id).eq("code","branch_manager").eq("status","active").single();
      if(roleError||!role)throw roleError??Error("role_missing");
      const {error}=await client.from("membership_roles").insert({school_id:school.id,membership_id:memberId,role_id:role.id,branch_id:branch.id});
      if(error)throw error;
      setDirectory(await fetchMembersDirectory({schoolId:school.id,currentProfileId:user?.id??null,isSchoolAdmin:true},client));setMemberId("");setNotice(language.success);
    }catch{setNotice(language.failure);}finally{setBusy(false);}
  };
  if(loading||authorizationLoading)return <div role="status" className="p-6">جارٍ التحقق من صلاحيات الحساب...</div>;
  if(!session)return <Redirect to="/login"/>;
  if(!school||!allowed||authorizationError)return <Redirect to="/post-login"/>;
  const icons={students:Users,teachers:GraduationCap,classes:BookOpen};
  return <main dir={direction} className="mx-auto max-w-6xl space-y-5 p-4 md:p-6">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="flex items-center gap-2 text-2xl font-bold text-[#0B4738]"><Building2/>{language.title}</h1><p className="mt-1 text-sm text-gray-500">{school.name} · {language.description}</p></div>
      {isSchoolAdmin&&<Button variant="outline" onClick={()=>navigate("/classes")}><Plus size={16}/>{language.addBranch}</Button>}
    </header>
    {load==="loading"?<Card className="p-8" role="status"><RefreshCw className="animate-spin"/></Card>:load==="error"?<Card className="p-5"><p role="alert">{language.error}</p><Button onClick={()=>setReload(x=>x+1)}><RefreshCw/></Button></Card>:branches.length===0?<Card className="p-6">{language.noBranches}</Card>:<>
      <Card className="space-y-3 p-4">
        <label className="block text-sm font-semibold" htmlFor="branch-workspace-select">{language.choose}</label>
        <select id="branch-workspace-select" className="h-12 w-full rounded-lg border bg-white px-3" value={selected} disabled={busy} onChange={e=>setSelected(e.target.value)}>
          {branches.map(b=><option key={b.id} value={b.id}>{b.name}{b.is_main?" — "+language.main:""}</option>)}
        </select>
      </Card>
      {branch&&<><h2 className="text-lg font-bold">{branch.name}</h2>
        {countError&&<p role="alert" className="text-sm text-red-700">{language.noCount}</p>}
        <div className="grid gap-4 sm:grid-cols-3">{branchModules.filter(module=>branch.access[module].view).map(module=>{
          const Icon=icons[module];
          return <Card key={module} className="space-y-4 p-5"><div className="flex items-center justify-between"><span className="font-semibold">{language[module]}</span><Icon className="text-[#0B4738]"/></div>
            <p className="text-3xl font-bold text-[#0B4738]">{counts?.[module]??"—"}</p><p className="text-xs text-gray-500">{language.active}</p>
            <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={()=>navigate(branchUrl("/"+module,branch.id))}>{language.open}</Button>{branch.access[module].manage&&<Button onClick={()=>navigate(branchUrl("/"+module+"/new",branch.id))}><Plus size={15}/>{language.new}</Button>}</div>
          </Card>;
        })}</div>
        {directory&&<Card className="space-y-4 p-5"><h3 className="flex items-center gap-2 font-bold"><ShieldCheck size={20}/>{language.current}</h3><div className="text-sm">{managers.length?managers.map(m=><p key={m.membershipId}>{m.fullName}</p>):language.none}</div>
          <h3 className="font-semibold">{language.assign}</h3><div className="flex flex-wrap gap-2"><select aria-label={language.member} className="min-w-0 flex-1 rounded-lg border px-3 py-2" value={memberId} disabled={busy} onChange={e=>setMemberId(e.target.value)}><option value="">{language.member}</option>{candidates.map(m=><option key={m.membershipId} value={m.membershipId}>{m.fullName}</option>)}</select><Button disabled={!memberId||busy} onClick={()=>void assign()}>{language.save}</Button></div>{notice&&<p role="status">{notice}</p>}
        </Card>}
      </>}
    </>}
  </main>;
}
