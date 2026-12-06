import { useMemo } from "react";
import { useLocale } from "@/contexts/LocaleContext";
import type { ClassHierarchy } from "@/lib/class-hierarchy";
type Choice={id:string;name:string;scheduleLabel:string|null;hierarchy?:ClassHierarchy};
export default function HierarchyClassPicker({classes,value,onChange}:{classes:Choice[];value:string;onChange:(value:string)=>void}){
 const {locale}=useLocale(); const ar=locale==="ar";
 const copy=ar?{category:"الفئة",duwam:"الدوام",class:"الحلقة",none:"دون تصنيف",noDuwam:"دون دوام",empty:"لا توجد حلقات ضمن هذا الفرع"}:{category:"Category",duwam:"Schedule",class:"Class",none:"Uncategorized",noDuwam:"No schedule",empty:"No classes in this branch"};
 const selected=classes.find(c=>c.id===value);
 const key=(c:Choice)=>c.hierarchy?.categoryId??"none";
 const duwamKey=(c:Choice)=>c.hierarchy?.duwamId??"none";
 const category=selected?key(selected):classes[0]?key(classes[0]):"none";
 const categories=useMemo(()=>[...new Map(classes.map(c=>[key(c),c.hierarchy?.categoryName??copy.none])).entries()],[classes,copy.none]);
 const within=classes.filter(c=>key(c)===category);
 const duwam=selected?duwamKey(selected):within[0]?duwamKey(within[0]):"none";
 const duwams=[...new Map(within.map(c=>[duwamKey(c),c.hierarchy?.duwamName??copy.noDuwam])).entries()];
 const choices=within.filter(c=>duwamKey(c)===duwam);
 const organized=classes.some(c=>c.hierarchy?.duwamId||c.hierarchy?.categoryId);
 const style="h-11 w-full min-w-0 rounded-md border border-gray-200 bg-white px-2 text-sm";
 return <div className="min-w-0 space-y-2">
  {organized&&<><label className="block space-y-1 text-sm font-semibold"><span>{copy.category}</span><select className={style} value={category} onChange={e=>{const next=classes.find(c=>key(c)===e.target.value);if(next)onChange(next.id);}}>{categories.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
  <label className="block space-y-1 text-sm font-semibold"><span>{copy.duwam}</span><select className={style} value={duwam} onChange={e=>{const next=within.find(c=>duwamKey(c)===e.target.value);if(next)onChange(next.id);}}>{duwams.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label></>}
  <label className="block space-y-1 text-sm font-semibold"><span>{copy.class}</span><select className={style} value={value} disabled={!classes.length} onChange={e=>onChange(e.target.value)}>{!classes.length&&<option value="">{copy.empty}</option>}{(organized?choices:classes).map(c=><option key={c.id} value={c.id}>{c.name}{c.scheduleLabel?" — "+c.scheduleLabel:""}</option>)}</select></label>
 </div>;
}
