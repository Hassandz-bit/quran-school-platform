import { deriveHifzCatchup, deriveAbsenceTargetCandidates, countCatchupDays, type HifzRecord, type HifzAssignedTarget, type HifzAbsenceDay, type CatchupItem } from "./hifz-catchup.ts";

export type PaperCatchupContext = { records:HifzRecord[]; targets:HifzAssignedTarget[]; absences:HifzAbsenceDay[] };
export type PaperCatchupCandidate = CatchupItem & { sourceKind:"record"|"target" };
export type PaperCatchupAttempt = {
  sourceKind:"record"|"target"; sourceId:string; sourceDate:string; surah:number;
  start:number; end:number; mark:string; errors:number; notes:string;
};
export function paperCatchupCandidates(context:PaperCatchupContext,studentId:string,date:string):PaperCatchupCandidate[] {
  const records=context.records.filter(r=>r.studentId===studentId);
  const targets=context.targets.filter(t=>t.studentId===studentId);
  const absences=context.absences.filter(a=>a.studentId===studentId);
  const failed=deriveHifzCatchup(records,date,targets).map(i=>({...i,sourceKind:"record" as const}));
  const missed=deriveAbsenceTargetCandidates(targets,absences,records,date).map(i=>({...i,sourceKind:"target" as const}));
  return [...failed,...missed].filter(i=>i.date<date).sort((a,b)=>a.date.localeCompare(b.date)||a.sourceId.localeCompare(b.sourceId));
}
export const paperCatchupDays=(items:readonly PaperCatchupCandidate[])=>countCatchupDays(items);
export function paperCatchupAttemptValid(a:PaperCatchupAttempt,date:string):boolean {
  return (a.sourceKind==="record"||a.sourceKind==="target") &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(a.sourceId) &&
    /^\d{4}-\d{2}-\d{2}$/.test(a.sourceDate)&&a.sourceDate<date&&
    Number.isInteger(a.surah)&&a.surah>=1&&a.surah<=114&&
    Number.isInteger(a.start)&&Number.isInteger(a.end)&&a.start>=1&&a.end>=a.start&&a.end<=300&&
    ["1","2","3","4","5","fail"].includes(a.mark)&&Number.isInteger(a.errors)&&a.errors>=0&&a.errors<=100&&
    typeof a.notes==="string"&&a.notes.length<=800&&!a.notes.includes("[QOS-CATCHUP:");
}
export function paperCatchupAttemptsValid(attempts:readonly PaperCatchupAttempt[],date:string,attendance:string,regular?:{surah:number;start:number;end:number}):boolean {
  if(!attempts.length)return true;
  if(attempts.length>20||!["present","late"].includes(attendance))return false;
  const overlap=(a:{surah:number;start:number;end:number},b:{surah:number;start:number;end:number})=>a.surah===b.surah&&a.start<=b.end&&b.start<=a.end;
  return attempts.every((a,i)=>paperCatchupAttemptValid(a,date)&&(!regular||!overlap(a,regular))&&
    attempts.slice(0,i).every(b=>!overlap(a,b)));
}
export function paperCatchupMatches(a:PaperCatchupAttempt,items:readonly PaperCatchupCandidate[]):boolean {
  return items.some(i=>i.sourceKind===a.sourceKind&&i.sourceId===a.sourceId&&i.date===a.sourceDate&&
    i.surahNumber===a.surah&&i.remaining.some(r=>a.start>=r.start&&a.end<=r.end));
}
