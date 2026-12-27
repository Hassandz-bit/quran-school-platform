import { useEffect, useState, type ReactNode } from "react";
import { Redirect } from "wouter";
import { useAuth } from "@/contexts/AuthContext";
import { fetchSchoolBranches } from "@/lib/classes";
import { scopeBranches, type BranchModule } from "@/lib/branch-workspace";

export default function BranchAcademicRoute({ children, module, requireManage = false }: {children: ReactNode; module: BranchModule; requireManage?: boolean}) {
  const { session, school, loading, authorizationLoading, authorizationError, isSchoolAdmin, activeRoleCodes } = useAuth();
  const eligible = isSchoolAdmin || activeRoleCodes.includes("branch_manager");
  const identity = session?.user.id + ":" + school?.id + ":" + module + ":" + requireManage;
  const [result, setResult] = useState<{identity: string; allowed: boolean}>();
  useEffect(() => {
    if (!session || !school || loading || authorizationLoading || authorizationError || !eligible) return;
    let active = true;
    void (async () => {
      try {
        const rows = await fetchSchoolBranches(school.id);
        const allowed = (await scopeBranches(school.id, rows, module, requireManage)).length > 0;
        if (active) setResult({identity, allowed});
      } catch { if (active) setResult({identity, allowed:false}); }
    })();
    return () => { active = false; };
  }, [identity, eligible, loading, authorizationLoading, authorizationError, session, school, module, requireManage]);
  if (loading || authorizationLoading) return <div role="status" className="p-6">جارٍ التحقق من صلاحيات الحساب...</div>;
  if (!session) return <Redirect to="/login"/>;
  if (!school || authorizationError || !eligible) return <Redirect to="/post-login"/>;
  if (result?.identity !== identity) return <div role="status" className="p-6">جارٍ التحقق من صلاحيات الحساب...</div>;
  if (!result.allowed) return <Redirect to="/branches"/>;
  return <>{children}</>;
}
