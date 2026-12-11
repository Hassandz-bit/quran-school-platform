export type ModuleStatus = "loading" | "ready" | "error";
export async function loadGuardianModule<T>(
  fetchData:()=>Promise<T>,isCurrent:()=>boolean,
  accept:(value:T)=>void,status:(value:ModuleStatus)=>void
):Promise<void>{
  if(!isCurrent())return;
  status("loading");
  try{
    const value=await fetchData();
    if(!isCurrent())return;
    accept(value);
    status("ready");
  }catch{
    if(isCurrent())status("error");
  }
}
