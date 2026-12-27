import { describe, expect, test, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { scopeBranches, fetchBranchWorkspace, countBranchRecords, chooseBranch, branchUrl } from "../client/src/lib/branch-workspace";

const branches=[{id:"main",name:"Main",is_main:true},{id:"north",name:"North",is_main:false},{id:"south",name:"South",is_main:false}];
function fixture(){
  const calls: Array<{table:string;filters:Record<string,string>;head?:boolean}>= [];
  const rpc=vi.fn(async(_name:string, args:Record<string,string>)=>{
    const {target_school_id,target_branch_id,target_permission_code}=args;
    return {data:target_school_id==="school-a" && target_branch_id==="north" && ["students.view","students.manage","classes.view"].includes(target_permission_code),error:null};
  });
  const from=vi.fn((table:string)=>{
    const filters:Record<string,string>={};let head=false;
    const query={
      select:(_columns:string,options?:{head?:boolean})=>{head=!!options?.head;return query;},
      eq:(key:string,value:string)=>{filters[key]=value;return query;},
      order:()=>query,
      then:(resolve:(x:unknown)=>unknown)=>{calls.push({table,filters:{...filters},head});return Promise.resolve(resolve(table==="branches"?{data:branches,error:null}:{count:7,error:null}));},
    };
    return query;
  });
  return {client:{rpc,from} as unknown as SupabaseClient,rpc,calls};
}
describe("branch workspace",()=>{
  test("accepts only exact branch permissions, distinguishing view and manage",async()=>{
    const {client,rpc}=fixture();
    expect(await scopeBranches("school-a",branches,"students",true,client)).toEqual([branches[1]]);
    expect(await scopeBranches("school-a",branches,"classes",true,client)).toEqual([]);
    expect(await scopeBranches("school-a",branches,"classes",false,client)).toEqual([branches[1]]);
    expect(await scopeBranches("school-b",branches,"students",false,client)).toEqual([]);
    expect(rpc.mock.calls.every(([name,args])=>name==="has_branch_permission"&&Boolean(args.target_school_id&&args.target_branch_id))).toBe(true);
  });
  test("workspace exposes one branch and counts only authorized modules in that exact school and branch",async()=>{
    const {client,calls}=fixture();
    const visible=await fetchBranchWorkspace("school-a",client);
    expect(visible.map(b=>b.id)).toEqual(["north"]);
    expect(await countBranchRecords("school-a",visible[0],client)).toEqual({students:7,teachers:null,classes:7});
    expect(calls.filter(c=>c.head)).toEqual([
      {table:"students",filters:{school_id:"school-a",branch_id:"north",status:"active"},head:true},
      {table:"classes",filters:{school_id:"school-a",branch_id:"north",status:"active"},head:true},
    ]);
  });
  test("explicit forbidden branch does not silently switch to a different or all branches",()=>{
    expect(chooseBranch([branches[1]],"south","main",false)).toBe("unavailable");
    expect(chooseBranch([branches[1]],"all","main",false)).toBe("unavailable");
    expect(chooseBranch([branches[1]],null,"all",false)).toBe("north");
    expect(chooseBranch(branches,"south","main",true)).toBe("south");
    expect(branchUrl("/students/new","north")).toBe("/students/new?branchId=north");
  });
});
