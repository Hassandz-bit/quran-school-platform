export type Certificate={id:string;studentName:string;raceTitle:string;schoolName:string;kind:string;award:"winner"|"participation";rank:number|null;issuedAt:string};
export const headings:Record<string,[string,string]>={hifz:["شهادة التميز في الحفظ","Memorization excellence"],revision:["شهادة الإتقان في المراجعة","Revision mastery"],recitation:["شهادة إجادة التسميع","Recitation excellence"],attendance:["شهادة المواظبة والانضباط","Attendance and commitment"],conduct:["شهادة حسن الخلق","Good conduct"],surah:["شهادة إنجاز قرآني","Quran achievement"]};
export function printExcellenceCertificate(certificate: Certificate,ar:boolean):boolean {
  return printExcellenceCertificates([certificate],ar);
}
export function printExcellenceCertificates(certificates: readonly Certificate[],ar:boolean):boolean {
  if(!certificates.length)return false;
  const tr=(a:string,b:string)=>ar?a:b;
  // Isolate printing from portal navigation and other students' records.
  const w=window.open("","_blank","width=1000,height=750");
  if(!w)return false;
  const d=w.document;
  d.documentElement.lang=ar?"ar":"en";d.documentElement.dir=ar?"rtl":"ltr";
  d.title=tr("شهادة سباق المتميزين","Excellence certificate");
  const style=d.createElement("style");style.textContent="@page{size:A4 landscape;margin:12mm}body{font-family:Tahoma,Arial,sans-serif;color:#124638;margin:0}.cert{border:8px double #b99a43;padding:8mm;text-align:center;min-height:178mm;box-sizing:border-box;break-inside:avoid;break-after:page;overflow-wrap:anywhere}.cert:last-child{break-after:auto}h1{font-size:30px;margin:12px 0;color:#89691f}h2{font-size:29px;margin:12px 0}p{font-size:17px;line-height:1.6;margin:8px 0}small{font-size:11px;overflow-wrap:anywhere}.signatures{display:flex;justify-content:space-between;gap:30px;margin:22px auto 12px;max-width:560px}.signature{width:42%;border-top:1px solid #b99a43;padding-top:6px;font-size:14px}";d.head.appendChild(style);
  for(const certificate of certificates){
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
  const signatures=d.createElement("div");signatures.className="signatures";
  for(const text of [tr("المعلم","Teacher"),tr("الإدارة","Administration")]){
    const line=d.createElement("div");line.className="signature";line.textContent=text;signatures.appendChild(line);
  }
  root.appendChild(signatures);
  }
  w.opener=null;w.focus();w.print();
  return true;
}

