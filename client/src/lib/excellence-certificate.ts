export type Certificate={id:string;studentName:string;raceTitle:string;schoolName:string;kind:string;award:"winner"|"participation";rank:number|null;issuedAt:string};
export const headings:Record<string,[string,string]>={hifz:["شهادة التميز في الحفظ","Memorization excellence"],revision:["شهادة الإتقان في المراجعة","Revision mastery"],recitation:["شهادة إجادة التسميع","Recitation excellence"],attendance:["شهادة المواظبة والانضباط","Attendance and commitment"],conduct:["شهادة حسن الخلق","Good conduct"],surah:["شهادة إنجاز قرآني","Quran achievement"]};
export function printExcellenceCertificate(certificate: Certificate,ar:boolean):boolean {
  const tr=(a:string,b:string)=>ar?a:b;
  // Isolate printing from portal navigation and other students' records.
  const w=window.open("","_blank","width=1000,height=750");
  if(!w)return false;
  const d=w.document;
  d.documentElement.lang=ar?"ar":"en";d.documentElement.dir=ar?"rtl":"ltr";
  d.title=tr("شهادة سباق المتميزين","Excellence certificate");
  const style=d.createElement("style");style.textContent="@page{size:A4 landscape;margin:12mm}body{font-family:Tahoma,Arial,sans-serif;color:#124638;margin:0;padding:12px}.cert{border:8px double #b99a43;padding:24px;text-align:center;min-height:150mm;box-sizing:border-box}h1{font-size:32px}h2{font-size:30px}p{font-size:18px;line-height:1.7}small{font-size:11px;overflow-wrap:anywhere}";d.head.appendChild(style);
  const root=d.createElement("main");root.className="cert";d.body.appendChild(root);
  const add=(tag:string,value:string)=>{const el=d.createElement(tag);el.textContent=value;root.appendChild(el);};
  add("p",certificate.schoolName);
  add("h1",certificate.award==="participation"?tr("شهادة مشاركة","Participation certificate"):(headings[certificate.kind]?.[ar?0:1]??tr("شهادة تميز","Excellence certificate")));
  add("p",tr("تُمنح هذه الشهادة إلى","Presented to"));
  add("h2",certificate.studentName);
  add("p",certificate.award==="winner"?tr("لحصوله على المركز "+certificate.rank,"For achieving rank "+certificate.rank):tr("تقديرًا لمشاركته","In recognition of participation"));
  add("p",certificate.raceTitle);
  add("p",tr("تاريخ الإصدار: ","Issued: ")+new Intl.DateTimeFormat(ar?"ar-DZ-u-nu-latn":"en-GB",{timeZone:"Africa/Algiers",dateStyle:"medium"}).format(new Date(certificate.issuedAt)));
  add("small",tr("رقم الشهادة: ","Certificate ID: ")+certificate.id);
  w.opener=null;w.focus();w.print();
  return true;
}

