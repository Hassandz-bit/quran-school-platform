import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseClient } from "./supabase.ts";

export const branchModules = ["students", "teachers", "classes"] as const;
export type BranchModule = typeof branchModules[number];
export type BranchAccess = { view: boolean; manage: boolean };
export type ScopedBranch = { id: string; name: string; is_main: boolean };
export async function branchModuleAccess(schoolId: string, branchId: string, module: BranchModule, client: SupabaseClient = getSupabaseClient()): Promise<BranchAccess> {
  const check = async (action: "view" | "manage") => {
    const { data, error } = await client.rpc("has_branch_permission", {
      target_school_id: schoolId, target_branch_id: branchId, target_permission_code: module + "." + action,
    });
    if (error) throw error;
    return data === true;
  };
  const [view, manage] = await Promise.all([check("view"), check("manage")]);
  return { view: view || manage, manage };
}
export async function scopeBranches<T extends { id: string }>(schoolId: string, branches: readonly T[], module: BranchModule, requireManage = false, client?: SupabaseClient): Promise<T[]> {
  const results = await Promise.all(branches.map(async branch => ({ branch, access: await branchModuleAccess(schoolId, branch.id, module, client) })));
  return results.filter(({ access }) => requireManage ? access.manage : access.view).map(({ branch }) => branch);
}
export function requestedBranch(): string | null {
  return typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("branchId");
}
export function branchUrl(path: string, branchId: string): string {
  return branchId && branchId !== "all" ? path + "?" + new URLSearchParams({branchId}) : path;
}
export function chooseBranch<T extends {id: string; is_main: boolean}>(branches: readonly T[], requested: string | null, current: string, allowAll: boolean): string {
  // Explicit unauthorized branch links must show no records, never fall back to another branch.
  if (requested) return branches.some(b=>b.id===requested) ? requested : "unavailable";
  if (branches.some(b => b.id === current)) return current;
  if (allowAll) return "all";
  return branches.find(b => b.is_main)?.id ?? branches[0]?.id ?? "";
}
export type WorkspaceBranch = ScopedBranch & { access: Record<BranchModule, BranchAccess> };
export async function fetchBranchWorkspace(schoolId: string, client: SupabaseClient = getSupabaseClient()): Promise<WorkspaceBranch[]> {
  const { data, error } = await client.from("branches").select("id,name,is_main").eq("school_id", schoolId).eq("status", "active").order("is_main", {ascending:false}).order("name");
  if (error) throw error;
  const branches = await Promise.all(((data ?? []) as ScopedBranch[]).map(async b => {
    const [students, teachers, classes] = await Promise.all(branchModules.map(module => branchModuleAccess(schoolId, b.id, module, client)));
    return {...b, access: {students, teachers, classes}};
  }));
  return branches.filter(b => branchModules.some(module => b.access[module].view));
}
export async function countBranchRecords(schoolId: string, branch: WorkspaceBranch, client: SupabaseClient = getSupabaseClient()) {
  const entries = await Promise.all(branchModules.map(async module => {
    if (!branch.access[module].view) return [module, null] as const;
    const { count, error } = await client.from(module).select("id", {count:"exact", head:true}).eq("school_id", schoolId).eq("branch_id", branch.id).eq("status", "active");
    if (error) throw error;
    return [module, count ?? 0] as const;
  }));
  return Object.fromEntries(entries) as Record<BranchModule, number | null>;
}
