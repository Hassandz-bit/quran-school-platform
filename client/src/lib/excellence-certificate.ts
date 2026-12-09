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
export const certificateCss=".excellence-certificate-shell{container-type:inline-size;min-width:0;width:100%}.cert{--gold:#d3aa55;position:relative;isolation:isolate;box-sizing:border-box;overflow:hidden;min-height:70cqw;padding:7cqw 14cqw 5cqw;text-align:center;color:var(--ink);background:var(--paper);border:1px solid var(--gold);break-inside:avoid;break-after:page;overflow-wrap:anywhere;print-color-adjust:exact;-webkit-print-color-adjust:exact;font-family:Tahoma,Arial,sans-serif}.cert:last-child{break-after:auto}.cert:before{content:'';position:absolute;inset:0;z-index:-2;background-color:var(--ink);background-image:var(--lattice);background-size:5cqw 5cqw;border:1.1cqw double var(--gold)}.cert:after{content:'';position:absolute;inset:3.5cqw;z-index:-1;background:radial-gradient(ellipse at center,#fffdf5 0%,var(--paper) 72%);border:.65cqw double var(--gold);border-radius:13cqw 13cqw 7cqw 7cqw;box-shadow:0 0 0 .3cqw var(--ink),0 0 0 .7cqw var(--gold)}.cert .corners{position:absolute;inset:1.3cqw;pointer-events:none;display:grid;grid-template-columns:1fr 1fr;align-content:space-between;justify-items:start;color:#f8df99;font-size:4.3cqw;line-height:1}.cert .corners span:nth-child(even){justify-self:end}.cert .crest{display:grid;place-items:center;width:6cqw;height:6cqw;border:.35cqw double var(--accent);border-radius:50%;background:var(--paper);color:var(--ink);font-size:4.1cqw;margin:0 auto .55cqw;box-shadow:0 0 0 .17cqw var(--gold)}.cert .school-name{font-size:2.15cqw;font-weight:700;margin:.6cqw auto}.cert h1{font-family:Georgia,'Times New Roman',Tahoma,serif;font-size:3.8cqw;line-height:1.35;margin:1cqw 0;color:var(--ink);font-weight:800}.cert .flourish{height:.24cqw;width:62%;margin:1.1cqw auto;background:linear-gradient(90deg,transparent,var(--accent),transparent)}.cert .recipient{font-size:1.8cqw;margin:1.1cqw 0}.cert .nameplate{font-size:3.1cqw;font-weight:800;line-height:1.5;margin:1cqw auto;padding:.8cqw 2cqw;color:#fff8e5;background:var(--ink);border:.45cqw double var(--gold);border-radius:2cqw;box-shadow:0 .35cqw .6cqw #0002}.cert .achievement{display:inline-block;max-width:100%;font-size:1.95cqw;font-weight:700;margin:.9cqw auto;padding:.6cqw 2cqw;border:.25cqw solid var(--accent);border-radius:2cqw;background:linear-gradient(110deg,#fff5d8,#f2d88e,#fff7df);color:#483519}.cert .race-title{font-size:2.1cqw;line-height:1.5;font-weight:700;margin:1cqw 0}.cert .class-name,.cert .issue-date{font-size:1.4cqw;margin:.55cqw 0}.cert .certificate-id{display:block;font-size:1cqw;line-height:1.4;margin:.4cqw auto}.cert .signatures{display:flex;justify-content:space-between;gap:8cqw;margin:2.8cqw auto .4cqw;width:94%}.cert .signature{width:42%;border-top:1px solid var(--accent);padding-top:.65cqw;font-size:1.45cqw;font-weight:600}.cert .rank-ribbon{position:absolute;top:0;left:5.3cqw;width:10cqw;height:19cqw;background:linear-gradient(90deg,var(--ink),var(--ink) 45%,#ffffff33 50%,var(--ink) 55%);border-inline:.35cqw solid var(--gold);clip-path:polygon(0 0,100% 0,100% 100%,50% 81%,0 100%);z-index:1}.cert .rank-medal{position:absolute;top:6cqw;left:4.1cqw;display:grid;place-items:center;width:12.4cqw;height:12.4cqw;border-radius:50%;border:.65cqw double #987125;background:radial-gradient(circle at 30% 20%,#fff9d3,#e2b44f 55%,#ae7922);color:#593a08;font-size:5.4cqw;font-weight:900;box-shadow:0 .3cqw .7cqw #0005;z-index:2}.cert .rank-medal.rank-2{background:radial-gradient(circle at 30% 20%,#fff,#cdd4db 55%,#8b99aa);border-color:#788594;color:#35404d}.cert .rank-medal.rank-3{background:radial-gradient(circle at 30% 20%,#ffe5c9,#dca16b 55%,#a96030);border-color:#a4673c;color:#58321b}.cert .side-ornament{position:absolute;right:5.7cqw;top:8.4cqw;color:var(--accent);font-size:5cqw;line-height:1.6;opacity:.9;pointer-events:none}.cert .footer-ornament{position:absolute;bottom:3.6cqw;left:50%;transform:translateX(-50%);color:var(--accent);font-size:2.5cqw;line-height:1}.cert .recipient,.cert .race-title,.cert .school-name,.cert .class-name,.cert .issue-date,.cert .nameplate{margin-inline:auto}@page{size:A4 landscape;margin:8mm}@media print{body{margin:0}.excellence-certificate-shell{width:281mm;container-type:inline-size}.cert{min-height:194mm;break-after:page}.excellence-certificate-shell:last-child .cert{break-after:auto}}"+Object.values(certificateThemes).map(t=>".theme-"+t.key+"{--ink:"+t.ink+";--accent:"+t.accent+";--paper:"+t.paper+";--lattice:url(\"data:image/svg+xml,"+encodeURIComponent("<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 80 80\"><g fill=\"none\" stroke=\"#d8b56a\" stroke-width=\"1.7\"><path d=\"M40 0 50 20 70 20 60 40 80 50 60 60 60 80 40 70 20 80 20 60 0 50 20 40 10 20 30 20Z M40 10 60 40 40 70 20 40Z M0 0 20 20 M80 0 60 20 M0 80 20 60 M80 80 60 60\"/><circle cx=\"40\" cy=\"40\" r=\"6\"/></g></svg>")+"\")}").join("");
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
  const style=d.createElement("style");style.textContent=certificateCss;d.head.appendChild(style);
  for(const certificate of certificates){
  const root=d.createElement("main");const theme=certificateTheme(certificate);root.className="cert theme-"+theme.key;const shell=d.createElement("section");shell.className="excellence-certificate-shell";shell.appendChild(root);d.body.appendChild(shell);
  const add=(tag:string,value:string,cls?:string)=>{const el=d.createElement(tag);if(cls)el.className=cls;el.textContent=value;root.appendChild(el);};
  const corners=d.createElement("div");corners.className="corners";for(let i=0;i<4;i++){const corner=d.createElement("span");corner.textContent=theme.motif;corners.appendChild(corner);}root.appendChild(corners);
  const crest=d.createElement("div");crest.className="crest";crest.textContent=theme.motif;root.appendChild(crest);
  if(certificate.award==="winner"&&certificate.rank!==null){add("div","","rank-ribbon");add("div",String(certificate.rank),"rank-medal rank-"+certificate.rank);}
  add("div",theme.motif+"\n"+theme.motif,"side-ornament");
  add("p",certificate.schoolName,"school-name");
  add("h1",certificate.award==="participation"?tr("شهادة مشاركة","Participation certificate"):(headings[certificate.kind]?.[ar?0:1]??tr("شهادة تميز","Excellence certificate")));
  add("div","","flourish");
  add("p",tr("تُمنح هذه الشهادة إلى","Presented to"),"recipient");
  add("h2",certificate.studentName,"nameplate");
  add("p",certificate.award==="winner"?tr("لحصوله على المركز "+certificate.rank,"For achieving rank "+certificate.rank):tr("تقديرًا لمشاركته","In recognition of participation"),"achievement");
  add("p",certificate.raceTitle,"race-title");
  if(certificate.className)add("p",certificate.className,"class-name");
  add("p",tr("تاريخ الإصدار: ","Issued: ")+new Intl.DateTimeFormat(ar?"ar-DZ-u-nu-latn":"en-GB",{timeZone:"Africa/Algiers",dateStyle:"medium"}).format(new Date(certificate.issuedAt)),"issue-date");
  add("small",tr("رقم الشهادة: ","Certificate ID: ")+certificate.id,"certificate-id");
  const signatures=d.createElement("div");signatures.className="signatures";
  for(const text of [tr("المعلم","Teacher"),tr("الإدارة","Administration")]){
    const line=d.createElement("div");line.className="signature";line.textContent=text;signatures.appendChild(line);
  }
  root.appendChild(signatures);
  add("div",theme.motif,"footer-ornament");
  }
  w.opener=null;w.focus();w.print();
  return true;
}

