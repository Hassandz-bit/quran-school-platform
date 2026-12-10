import { QURAN_SURAHS } from "@/lib/memorization";
import { PAGE_W,PAGE_H,ROW_Y,ROW_STEP,MARKERS,groups,markX,sheetBits,bitPoint,type PaperSheet } from "@/lib/paper-followup";
export default function PaperFollowupForm({sheet,schoolName}:{sheet:PaperSheet;schoolName:string}){
 return <svg xmlns="http://www.w3.org/2000/svg" viewBox={`0 0 ${PAGE_W} ${PAGE_H}`} width="100%" aria-label="كشف المتابعة الورقية" fontFamily="Tahoma,Arial,sans-serif" role="img">
  <rect width={PAGE_W} height={PAGE_H} fill="white"/>
  {MARKERS.map(([x,y])=><rect key={x+":"+y} x={x-13} y={y-13} width={26} height={26} fill="#000"/>)}
  <g fill="#111" textAnchor="start" direction="rtl"><text x="1538" y="61" fontSize="24" fontWeight="bold">{schoolName}</text><text x="1538" y="102" fontSize="32" fontWeight="bold">كشف المتابعة التربوية اليومية</text>
   <text x="1538" y="141" fontSize="22">{sheet.className} — {sheet.teacherName}</text><text x="1538" y="176" fontSize="20">{sheet.date} • {sheet.page}/{sheet.total}</text></g>
  {sheetBits(sheet.id).map((b,i)=>{const q=bitPoint(i);return <rect key={i} x={q.x-4} y={q.y-4} width={8} height={8} fill={b?"black":"white"}/>})}
  <text x="100" y="119" fontSize="17" fill="#111" direction="ltr">{sheet.id}</text>
  <text x="100" y="146" fontSize="16" fill="#111">QuranOS • OMR v1 • A4</text>
  <rect x="45" y="194" width="1510" height="74" rx="8" fill="#f5f5f5" stroke="#555"/>
  <g fill="#111" fontSize="19" textAnchor="start" direction="rtl"><text x="1535" y="221">ظلّل دائرة واحدة فقط لكل مجموعة. ح: حاضر، غ: غائب، ت: متأخر، ع: غياب بعذر.</text><text x="1535" y="250">5 ممتاز، 4 جيد، 2 متوسط، 1 يعيد (استظهر أو راجع)، × لم يستظهر/لم يراجع، – لم يقيّم. اكتب المقطع والملاحظات في الخانة اليسرى.</text></g>
  <g fill="#111" fontSize="19" fontWeight="bold" textAnchor="middle" direction="rtl"><text x="1450" y="291">اسم التلميذ</text><text x="140" y="291">المقطع / الملاحظات</text>{groups.map(g=><text key={g.id} x={g.x+g.w/2} y="291">{g.ar}</text>)}</g>
  {sheet.roster.map((s,r)=><g key={s.id}>
   <rect x="45" y={ROW_Y-23+r*ROW_STEP} width="1510" height={ROW_STEP-4} rx="4" fill="none" stroke="#888"/>
   <text x="1540" y={ROW_Y+11+r*ROW_STEP} fontSize={s.name.length>24?15:20} textAnchor="start" direction="rtl" fill="#111" textLength={s.name.length>18?Math.min(178,s.name.length*9):undefined} lengthAdjust="spacingAndGlyphs">{s.name}</text>
   <text x="1540" y={ROW_Y+37+r*ROW_STEP} fontSize="15" fill="#555" textAnchor="end">{(sheet.page-1)*8+r+1}</text>
   {groups.map(g=><g key={g.id}>{g.options.map((_,i)=><g key={i}><circle cx={markX(g,i)} cy={ROW_Y+r*ROW_STEP} r="8.5" stroke="#111" strokeWidth="1.8" fill="white"/><text x={markX(g,i)} y={ROW_Y+32+r*ROW_STEP} fontSize="17" textAnchor="middle" fill="#111">{g.labels[i]}</text></g>)}</g>)}
   <path d={`M55 ${ROW_Y+14+r*ROW_STEP} H220 M55 ${ROW_Y+44+r*ROW_STEP} H220`} stroke="#aaa" strokeDasharray="4 4"/>
  </g>)}
  <g fill="#111" textAnchor="start" direction="rtl" fontSize="19">{[0,1].map(n=><text key={n} x="1518" y={1028+n*26} fontSize="18">{groups.filter(g=>g.id!=="attendance"&&g.id!=="conduct").slice(n*2,n*2+2).map(g=>{const p=sheet.program?.[g.id];return g.ar+": "+(p?(QURAN_SURAHS.find(s=>s.number===p.surah)?.name??p.surah)+" "+p.start+"–"+p.end:"........................");}).join("     |     ")}</text>)}<text x="1518" y="1083">توقيع المعلم: ....................................................</text></g>
 </svg>;
}
