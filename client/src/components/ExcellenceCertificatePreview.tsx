import { certificateCss, certificateTheme, headings, type Certificate } from "@/lib/excellence-certificate";

export default function ExcellenceCertificatePreview({certificate:c,ar}:{certificate:Certificate;ar:boolean}){
 const t=certificateTheme(c);
 const tr=(a:string,b:string)=>ar?a:b;
 return <div className="excellence-certificate-shell" dir={ar?"rtl":"ltr"}>
  <style>{certificateCss}</style>
  <main className={"cert theme-"+t.key}>
   <div className="corners" aria-hidden="true">{[0,1,2,3].map(n=><span key={n}>{t.motif}</span>)}</div>
   <div className="crest" aria-hidden="true">{t.motif}</div>
   {c.award==="winner"&&c.rank!==null&&<><div className="rank-ribbon" aria-hidden="true"/><div className={"rank-medal rank-"+c.rank} aria-hidden="true">{c.rank}</div></>}
   <div className="side-ornament" aria-hidden="true">{t.motif}<br/>{t.motif}</div>
   <p className="school-name">{c.schoolName}</p>
   <h1>{c.award==="participation"?tr("شهادة مشاركة","Participation certificate"):headings[c.kind]?.[ar?0:1]??tr("شهادة تميز","Excellence certificate")}</h1>
   <div className="flourish"/>
   <p className="recipient">{tr("تُمنح هذه الشهادة إلى","Presented to")}</p>
   <h2 className="nameplate">{c.studentName}</h2>
   <p className="achievement">{c.award==="winner"?tr("لحصوله على المركز "+c.rank,"For achieving rank "+c.rank):tr("تقديرًا لمشاركته","In recognition of participation")}</p>
   <p className="race-title">{c.raceTitle}</p>
   {c.className&&<p className="class-name">{c.className}</p>}
   <p className="issue-date">{tr("تاريخ الإصدار: ","Issued: ")}{new Intl.DateTimeFormat(ar?"ar-DZ-u-nu-latn":"en-GB",{timeZone:"Africa/Algiers",dateStyle:"medium"}).format(new Date(c.issuedAt))}</p>
   <small className="certificate-id">{tr("رقم الشهادة: ","Certificate ID: ")}{c.id}</small>
   <div className="signatures"><div className="signature">{tr("المعلم","Teacher")}</div><div className="signature">{tr("الإدارة","Administration")}</div></div>
   <div className="footer-ornament" aria-hidden="true">{t.motif}</div>
  </main>
 </div>;
}
