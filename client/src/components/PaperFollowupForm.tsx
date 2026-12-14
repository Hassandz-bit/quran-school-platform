import { studyMode } from "@/lib/class-study-modes";
import { QURAN_SURAHS } from "@/lib/memorization";
import {
  PAGE_W, PAGE_H, MARKERS, LEVEL_TOP, LEVEL_STEP, NOTES_END,
  levelGroups, levelSignature, signaturePoint, attendanceX, bitPoint, sheetBits, type PaperSheet,
} from "@/lib/paper-followup";

const columns = [45, NOTES_END, 600, 730, 860, 990, 1120, 1294, 1510, 1555];
const headers = ["المقطع والملاحظات", "السلوك", "مراجعة بعيدة", "مراجعة قريبة", "تسميع جديد", "حفظ جديد", "الحضور", "اسم التلميذ", "م"];
const fit = (text: string, width: number, size: number) =>
  text.length * size * .61 > width ? { textLength: width, lengthAdjust: "spacingAndGlyphs" } : {};

export default function PaperFollowupForm({sheet,schoolName}:{sheet:PaperSheet;schoolName:string}){
 const activities=levelGroups.slice(1,5);
 const personal=activities.filter(a=>studyMode(sheet.studyModes,a.id)==="individual");
 const common=activities.filter(a=>studyMode(sheet.studyModes,a.id)==="group");
 const bottom=LEVEL_TOP+sheet.roster.length*LEVEL_STEP;
 return <svg xmlns="http://www.w3.org/2000/svg" viewBox={`0 0 ${PAGE_W} ${PAGE_H}`} width="100%" aria-label="كشف المتابعة الورقية" fontFamily="Tahoma,Arial,sans-serif" fill="#111" role="img">
  <rect width={PAGE_W} height={PAGE_H} fill="white"/>
  {MARKERS.map(([x,y])=><rect key={x+":"+y} x={x-13} y={y-13} width={26} height={26} fill="#000"/>)}
  {sheetBits(sheet.id).map((b,i)=>{const q=bitPoint(i);return <rect key={i} x={q.x-4} y={q.y-4} width={8} height={8} fill={b?"black":"white"}/>})}
  {levelSignature.map((b,i)=>{const q=signaturePoint(i);return <rect key={i} x={q.x-6} y={q.y-6} width={12} height={12} fill={b?"black":"white"}/>})}
  <text x="95" y="121" fontSize="17" direction="ltr">{sheet.id}</text>
  <text x="95" y="148" fontSize="16" fill="#404040">QuranOS  /  V2  /  A4</text>
  <g direction="rtl" textAnchor="start">
   <text x="1545" y="55" fontSize="23" fontWeight="bold" {...fit(schoolName,860,23)}>{schoolName}</text>
   <text x="1545" y="97" fontSize="34" fontWeight="bold">كشف المتابعة التربوية اليومية</text>
   <text x="1545" y="139" fontSize="22" {...fit(sheet.className+sheet.teacherName,600,22)}>{sheet.className}   —   {sheet.teacherName}</text>
   <text x="865" y="139" fontSize="22">{sheet.date}   •   {sheet.page} / {sheet.total}</text>
  </g>
  <rect x="45" y="166" width="1510" height="67" rx="7" fill="#f4f6f6" stroke="#7d8787"/>
  {common.length>0?<g fontSize="19" direction="rtl" textAnchor="start">
    {common.map((g,i)=>{
     const p=sheet.approvedProgram?.[g.id]??sheet.program?.[g.id];
     const width=1510/common.length,x=1555-width*i;
     return <g key={g.id}>
       {i>0&&<path d={`M${x} 166 v67`} stroke="#7d8787" strokeWidth={1.5}/>}
       <text x={x-18} y="190" fontWeight="bold">{g.ar} · جماعي</text>
       <text x={x-18} y="219">{p?(QURAN_SURAHS[p.surah-1]?.name+" "+p.start+"–"+p.end):"السورة ...................   من ....... إلى ......."}</text>
     </g>
    })}
  </g>:<g fontSize="20" direction="rtl" textAnchor="start">
   <text x="1535" y="192" fontWeight="bold">اكتب رقمًا واحدًا في وسط كل خانة بالقلم الداكن.  5 ممتاز،  4 جيد،  3 حسن،  2 متوسط،  1 يعيد.  ضع × لعدم الاستظهار أو المراجعة، وشرطة (–) لغير المقيّم.</text>
   <text x="1535" y="220">ظلّل مربعًا واحدًا للحضور. ح حاضر، غ غائب، ت متأخر، ع غياب بعذر. ضع شرطة في خانات تقييم الغائب. اترك العلامات السوداء ظاهرة عند التصوير.</text>
  </g>}
  <rect x="45" y="247" width="1510" height={LEVEL_TOP-247} fill="#e2e8e8"/>
  <g fontSize="19" fontWeight="bold" textAnchor="middle" direction="rtl">
   {headers.map((label,i)=><text key={label} x={(columns[i]+columns[i+1])/2} y={i===6?268:281}>{i===0&&personal.length?"المقاطع الفردية والملاحظات":label}</text>)}
   {levelGroups[0].labels.map((label,i)=><text key={label} fontSize="17" x={attendanceX(i)} y="289">{label}</text>)}
  </g>
  {sheet.roster.map((s,r)=>{
    const top=LEVEL_TOP+r*LEVEL_STEP,cy=top+LEVEL_STEP/2;
    return <g key={s.id}>
     <rect x="1294" y={top} width="261" height={LEVEL_STEP} fill={r%2?"#edf1f1":"#f9fbfb"}/>
     <text x="1532" y={cy+7} fontSize="19" textAnchor="middle">{(sheet.page-1)*8+r+1}</text>
     <text x="1499" y={cy+7} fontSize="21" textAnchor="start" direction="rtl" {...fit(s.name,193,21)}>{s.name}</text>
     {levelGroups[0].labels.map((_,i)=><rect key={i} x={attendanceX(i)-13} y={cy-13} width="26" height="26" stroke="#202627" strokeWidth="2" fill="white"/>)}
     <path d={`M57 ${cy} H${NOTES_END-12}`} stroke="#a4aaaa" strokeDasharray="5 5"/>
     {personal.length>2&&<path d={`M267 ${top} v${LEVEL_STEP}`} stroke="#a4aaaa"/>}
     {personal.map((g,i)=><text key={g.id} x={480-219*Math.floor(i/2)} y={top+26+43*(i%2)}
       direction="rtl" fontSize="15" fill="#334942">{g.ar}</text>)}
     <path d={`M45 ${top} H1555`} stroke="#242a2b" strokeWidth={r%2?1.6:2.5}/>
    </g>;
  })}
  <g fill="none" stroke="#242a2b">
   <rect x="45" y="247" width="1510" height={bottom-247} strokeWidth="2.8"/>
   {columns.slice(1,-1).map(x=><path key={x} d={`M${x} 247 V${bottom}`} strokeWidth={[NOTES_END,1120,1294].includes(x)?2.8:1.6}/>)}
   {[1,2,3].map(i=><path key={i} d={`M${1121+i*43} 274 V${bottom}`} stroke="#748080" strokeWidth="1.1"/>)}
  </g>
  <g textAnchor="start" direction="rtl" fontSize="19">
   {sheet.studyModes?<g fontSize="18">
     <text x="1548" y="1025">ظلّل الحضور. ح حاضر، غ غائب، ت متأخر، ع غياب بعذر. اكتب رقمًا واحدًا في كل خانة.</text>
     <text x="1548" y="1060">5 ممتاز، 4 جيد، 3 حسن، 2 متوسط، 1 يعيد، × لم يستظهر أو يراجع، وشرطة لغير المقيّم.</text>
   </g>:levelGroups.slice(1,5).map((g,i)=>{
     const p=sheet.program?.[g.id];
     return <text key={g.id} x={1548-(i%2)*490} y={1030+Math.floor(i/2)*35}>{g.ar}{"  ·  "}{p?(QURAN_SURAHS.find(s=>s.number===p.surah)?.name??p.surah)+" "+p.start+"–"+p.end:"............................................"}</text>;
   })}
   <text x="493" y="1050">توقيع المعلم  .........................................</text>
  </g>
 </svg>;
}
