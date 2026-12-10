export function weeklyDates(start:string):string[]{
 const d=new Date(start+"T00:00:00Z");
 if(!start||!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==start)return [];
 return Array.from({length:7},(_,i)=>{const n=new Date(d);n.setUTCDate(n.getUTCDate()+i);return n.toISOString().slice(0,10);});
}
export async function prepareWeeklySheets<T extends {id:string;date:string;page:number}>(start:string,selected:readonly string[],readDate:(date:string)=>Promise<T[]>,issueDate:(date:string)=>Promise<void>){
 const sheets:T[]=[],failures:string[]=[];
 for(const date of weeklyDates(start).filter(d=>selected.includes(d))){
  try{
   let existing=await readDate(date);
   if(!existing.length){await issueDate(date);existing=await readDate(date);}
   if(!existing.length||existing.some(s=>s.date!==date)||new Set(existing.map(s=>s.id)).size!==existing.length)throw Error("invalid sheets");
   sheets.push(...[...existing].sort((a,b)=>a.page-b.page));
  }catch{failures.push(date);}
 }
 return {sheets,failures};
}
