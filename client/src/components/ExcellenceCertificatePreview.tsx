import { certificateTheme, headings, type Certificate } from "@/lib/excellence-certificate";

export default function ExcellenceCertificatePreview({certificate:c,ar}:{certificate:Certificate;ar:boolean}){
 const t=certificateTheme(c);
 const tr=(a:string,b:string)=>ar?a:b;
 return <div dir={ar?"rtl":"ltr"} className="relative overflow-hidden rounded-sm border-[3px] p-2 shadow-sm" style={{borderColor:t.ink,background:t.paper,color:t.ink}}>
  <div className="relative border-2 border-double px-5 py-6 text-center sm:px-10 sm:py-8" style={{borderColor:t.accent}}>
   {["start-1 top-1","end-1 top-1","start-1 bottom-1","end-1 bottom-1"].map(position=><span key={position} aria-hidden="true" className={"absolute text-2xl "+position} style={{color:t.accent}}>{t.motif}</span>)}
   <div className="mx-auto mb-3 grid size-12 place-items-center rounded-full border-4 border-double text-3xl" style={{borderColor:t.accent}} aria-hidden="true">{t.motif}</div>
   <p className="text-sm font-semibold">{c.schoolName}</p>
   <div className="mx-auto my-3 h-px w-20" style={{background:t.accent}}/>
   <h3 className="text-xl font-bold sm:text-2xl">{c.award==="participation"?tr("شهادة مشاركة","Participation certificate"):headings[c.kind]?.[ar?0:1]??tr("شهادة تميز","Excellence certificate")}</h3>
   <p className="mt-3 text-sm">{tr("تُمنح هذه الشهادة إلى","Presented to")}</p>
   <p className="my-2 break-words text-xl font-bold sm:text-2xl">{c.studentName}</p>
   <p className="text-sm">{c.raceTitle}</p>
   {c.className&&<p className="text-sm">{c.className}</p>}
   <p className="mx-auto my-3 inline-block rounded-full border px-4 py-1 text-sm font-bold" style={{borderColor:t.accent}}>{c.award==="winner"?tr("المركز ","Rank ")+c.rank:tr("تقديرًا لمشاركته","In recognition of participation")}</p>
   <div className="mt-4 grid grid-cols-2 gap-8 text-xs"><div className="border-t pt-1" style={{borderColor:t.accent}}>{tr("المعلم","Teacher")}</div><div className="border-t pt-1" style={{borderColor:t.accent}}>{tr("الإدارة","Administration")}</div></div>
   <p className="mt-4 break-all text-[10px] opacity-80">{c.id}</p>
  </div>
 </div>;
}
