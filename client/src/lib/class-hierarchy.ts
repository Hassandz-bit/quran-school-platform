import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseClient } from "./supabase.ts";
export type ClassCategory = { id: string; name: string };
export type ClassHierarchy = { categoryId: string | null; categoryName: string | null; duwamId: string | null; duwamName: string | null };
export async function fetchCategories(schoolId: string, branchId: string): Promise<ClassCategory[]> {
 const {data,error}=await getSupabaseClient().from("class_categories").select("id,name").eq("school_id",schoolId).eq("branch_id",branchId).order("name");
 if(error) throw error;
 return (data??[]) as ClassCategory[];
}
export async function saveCategory(schoolId:string,branchId:string,name:string,id?:string) {
 const client=getSupabaseClient();
 const clean=name.trim();
 if(clean.length<2||clean.length>120) throw new Error("category_name_invalid");
 const {data:allowed,error:permissionError}=await client.rpc("has_branch_permission",{target_school_id:schoolId,target_branch_id:branchId,target_permission_code:"classes.manage"});
 if(permissionError||allowed!==true) throw new Error("category_permission_required");
 const query=id?client.from("class_categories").update({name:clean}).eq("school_id",schoolId).eq("branch_id",branchId).eq("id",id):client.from("class_categories").insert({school_id:schoolId,branch_id:branchId,name:clean});
 const {data,error}=await query.select("id,name").single();
 if(error||!data) throw error??new Error("category_not_saved");
 return data as ClassCategory;
}
// Enrich only the already-authorized class IDs. Optional for older caches or pre-migration deployments.
export async function fetchClassHierarchy(client:SupabaseClient,schoolId:string,classIds:string[]):Promise<Map<string,ClassHierarchy>> {
 const result=new Map<string,ClassHierarchy>();
 if(!classIds.length)return result;
 try{
  const {data,error}=await client.from("classes").select("id,duwam_id,duwams!classes_duwam_scope_fk(id,name,category_id,class_categories!duwams_category_scope_fk(id,name))").eq("school_id",schoolId).in("id",classIds);
  if(error) return result;
  type Joined={id:string;duwam_id:string|null;duwams:{id:string;name:string;category_id:string|null;class_categories:{id:string;name:string}|null}|null};
  for(const row of (data??[]) as unknown as Joined[]){
   const d=row.duwams; const c=d?.class_categories;
   if(!classIds.includes(row.id) || !d?.id) continue;
   result.set(row.id,{duwamId:d?.id??null,duwamName:d?.name??null,categoryId:c?.id??null,categoryName:c?.name??null});
  }
 }catch{/* Preserve legacy class selection if metadata is unavailable. */}
 return result;
}
