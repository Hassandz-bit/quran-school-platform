export type Certificate={className?:string;id:string;studentName:string;raceTitle:string;schoolName:string;kind:string;award:"winner"|"participation";rank:number|null;issuedAt:string};
export const headings:Record<string,[string,string]>={hifz:["شهادة التميز في الحفظ","Memorization excellence"],revision:["شهادة الإتقان في المراجعة","Revision mastery"],recitation:["شهادة إجادة التسميع","Recitation excellence"],attendance:["شهادة المواظبة والانضباط","Attendance and commitment"],conduct:["شهادة حسن الخلق","Good conduct"],surah:["شهادة إنجاز قرآني","Quran achievement"]};
export const certificateThemes={
 hifz:{key:"hifz",ink:"#104d3d",accent:"#a47b29",paper:"#f5fbf6",motif:"✦"},
 revision:{key:"revision",ink:"#243c76",accent:"#ad883e",paper:"#f4f6ff",motif:"◈"},
 recitation:{key:"recitation",ink:"#5c356d",accent:"#b38b50",paper:"#fcf5ff",motif:"✧"},
 attendance:{key:"attendance",ink:"#27556d",accent:"#af762a",paper:"#f5fbff",motif:"◇"},
 conduct:{key:"conduct",ink:"#704725",accent:"#bf9847",paper:"#fffaf0",motif:"❖"},
 surah:{key:"surah",ink:"#76513e",accent:"#ad7c38",paper:"#fff8f4",motif:"✵"},
 participation:{key:"participation",ink:"#39585e",accent:"#809b94",paper:"#f6faf9",motif:"✶"}
} as const;
export function certificateTheme(certificate:Certificate){
 if(certificate.award==="participation")return certificateThemes.participation;
 return certificateThemes[certificate.kind as keyof typeof certificateThemes]??certificateThemes.hifz;
}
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
  const style=d.createElement("style");style.textContent="@page{size:A4 landscape;margin:10mm}*{box-sizing:border-box}body{font-family:Tahoma,Arial,sans-serif;margin:0}.cert{position:relative;isolation:isolate;min-height:186mm;padding:9mm 16mm 7mm;text-align:center;break-inside:avoid;break-after:page;overflow-wrap:anywhere;color:var(--ink);border:3px solid var(--ink);outline:1px solid var(--accent);outline-offset:-7px;background:var(--paper);print-color-adjust:exact;-webkit-print-color-adjust:exact}.cert:last-child{break-after:auto}.cert:before{content:'';position:absolute;inset:11px;border:1px solid var(--accent);pointer-events:none;z-index:-1;background:linear-gradient(45deg,var(--accent) 0 2px,transparent 2px) top left/19px 19px repeat-x;opacity:.7}.cert:after{content:'';position:absolute;inset:15px;border:3px double var(--ink);pointer-events:none;z-index:-1}.corners{position:absolute;inset:18px;pointer-events:none;display:flex;justify-content:space-between;color:var(--accent);font-size:30px}.crest{display:inline-grid;place-items:center;width:55px;height:55px;border:3px double var(--accent);border-radius:50%;color:var(--ink);font-size:32px;margin:2px auto 5px}.cert h1{font-size:clamp(24px,3vw,32px);margin:8px 0;color:var(--ink);letter-spacing:.3px}.cert h2{font-size:30px;margin:10px 0;color:var(--ink)}.cert p{font-size:17px;line-height:1.5;margin:6px 0}.cert small{font-size:10px;overflow-wrap:anywhere}.signatures{display:flex;justify-content:space-between;gap:30px;margin:23px auto 10px;max-width:560px}.signature{width:40%;border-top:1px solid var(--accent);padding-top:6px;font-size:14px}.seal{position:absolute;bottom:19mm;inset-inline-end:18mm;width:45px;height:45px;border:3px double var(--accent);border-radius:50%;color:var(--accent);display:grid;place-items:center;font-size:22px}"+Object.values(certificateThemes).map(t=>".theme-"+t.key+"{--ink:"+t.ink+";--accent:"+t.accent+";--paper:"+t.paper+"}").join("");d.head.appendChild(style);
  for(const certificate of certificates){
  const root=d.createElement("main");const theme=certificateTheme(certificate);root.className="cert theme-"+theme.key;d.body.appendChild(root);
  const add=(tag:string,value:string)=>{const el=d.createElement(tag);el.textContent=value;root.appendChild(el);};
  const corners=d.createElement("div");corners.className="corners";for(let i=0;i<2;i++){const corner=d.createElement("span");corner.textContent=theme.motif;corners.appendChild(corner);}root.appendChild(corners);
  const crest=d.createElement("div");crest.className="crest";crest.textContent=theme.motif;root.appendChild(crest);
  add("p",certificate.schoolName);
  add("h1",certificate.award==="participation"?tr("شهادة مشاركة","Participation certificate"):(headings[certificate.kind]?.[ar?0:1]??tr("شهادة تميز","Excellence certificate")));
  add("p",tr("تُمنح هذه الشهادة إلى","Presented to"));
  add("h2",certificate.studentName);
  add("p",certificate.award==="winner"?tr("لحصوله على المركز "+certificate.rank,"For achieving rank "+certificate.rank):tr("تقديرًا لمشاركته","In recognition of participation"));
  add("p",certificate.raceTitle);
  if(certificate.className)add("p",certificate.className);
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

