/** Pure catch-up projection for documented new-hifz records.
 * Absence without an explicit assigned passage is not inferred.
 * This projection does not mutate attendance or memorization records.
 */
export type HifzRecord = {
  id: string; studentId: string; recordDate: string; createdAt: string;
  sessionType: string; surahNumber: number; ayahStart: number; ayahEnd: number;
  rating: number; recitationResult: string | null;
};
export type VerseRange = { start: number; end: number };
export type CatchupItem = {
  sourceId: string; studentId: string; date: string; surahNumber: number;
  original: VerseRange; remaining: VerseRange[];
};
export function subtractVerseRange(ranges: readonly VerseRange[], covered: VerseRange): VerseRange[] {
  if (!Number.isInteger(covered.start) || !Number.isInteger(covered.end) || covered.start < 1 || covered.end < covered.start) return [...ranges];
  return ranges.flatMap(r => {
    if (covered.end < r.start || covered.start > r.end) return [r];
    const result: VerseRange[] = [];
    if (covered.start > r.start) result.push({ start: r.start, end: covered.start - 1 });
    if (covered.end < r.end) result.push({ start: covered.end + 1, end: r.end });
    return result;
  });
}
export function deriveHifzCatchup(records: readonly HifzRecord[], asOf: string): CatchupItem[] {
  const ordered = [...new Map(records.filter(r => r.sessionType === "new_hifz" && r.recordDate <= asOf &&
    Number.isInteger(r.surahNumber) && r.surahNumber >= 1 && r.surahNumber <= 114 &&
    Number.isInteger(r.ayahStart) && Number.isInteger(r.ayahEnd) && r.ayahStart >= 1 && r.ayahEnd >= r.ayahStart).map(r => [r.id,r])).values()]
    .sort((a,b) => a.recordDate.localeCompare(b.recordDate) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  const items: CatchupItem[] = [];
  for (const r of ordered) {
    const range = { start: r.ayahStart, end: r.ayahEnd };
    if (r.recitationResult === "not_memorized" || (r.recitationResult === "memorized" && r.rating === 1)) {
      items.push({sourceId:r.id, studentId:r.studentId,date:r.recordDate,surahNumber:r.surahNumber,original:range,remaining:[range]});
    } else if (r.recitationResult === "memorized" && r.rating >= 2 && r.rating <= 5) {
      for (const item of items) {
        if (item.studentId === r.studentId && item.surahNumber === r.surahNumber)
          item.remaining = subtractVerseRange(item.remaining, range);
      }
    }
  }
  return items.filter(i => i.remaining.length > 0);
}
export function countCatchupDays(items: readonly CatchupItem[]): number {
  return new Set(items.map(i => i.date)).size;
}

/** A teacher-assigned target due on an absent day is evidence of a documented
 * assignment, not proof that the same passage was taught to the entire class.
 * Keep these candidates separate from the confirmed missed-lesson count.
 */
export type HifzAssignedTarget = {
  id: string; studentId: string; assignedOn: string; dueOn: string;
  status: string; kind: string; surahNumber: number; ayahStart: number; ayahEnd: number;
};
export type HifzAbsenceDay = { sessionId: string; studentId: string; date: string; status: string };
export type CatchupTargetCandidate = CatchupItem & { attendanceSessionId: string; assignedOn: string };
export function deriveAbsenceTargetCandidates(
  targets: readonly HifzAssignedTarget[],
  absences: readonly HifzAbsenceDay[],
  records: readonly HifzRecord[],
  asOf: string
): CatchupTargetCandidate[] {
  const absenceByDay = new Map(absences.filter(a=>a.date<=asOf && (a.status==="absent" || a.status==="excused_absence")).map(a=>[a.studentId+":"+a.date,a]));
  const candidates: CatchupTargetCandidate[]=[];
  for (const t of new Map(targets.map(t=>[t.id,t])).values()) {
    if(t.status!=="active" || t.kind!=="new_memorization" || t.assignedOn>t.dueOn || t.dueOn>asOf ||
      !Number.isInteger(t.surahNumber) || t.surahNumber<1 || t.surahNumber>114 ||
      !Number.isInteger(t.ayahStart) || !Number.isInteger(t.ayahEnd) || t.ayahStart<1 || t.ayahEnd<t.ayahStart) continue;
    const absence=absenceByDay.get(t.studentId+":"+t.dueOn);
    if(!absence) continue;
    const original={start:t.ayahStart,end:t.ayahEnd};
    let remaining: VerseRange[]=[original];
    for(const r of records) {
      if(r.studentId!==t.studentId || r.surahNumber!==t.surahNumber ||
        r.recordDate<t.assignedOn || r.recordDate>asOf ||
        !["new_hifz","new_memorization","assessment"].includes(r.sessionType) ||
        r.recitationResult!=="memorized" || r.rating<2 || r.rating>5) continue;
      remaining=subtractVerseRange(remaining,{start:r.ayahStart,end:r.ayahEnd});
      if(!remaining.length) break;
    }
    if(remaining.length) candidates.push({sourceId:t.id,studentId:t.studentId,date:t.dueOn,surahNumber:t.surahNumber,
      original,remaining,attendanceSessionId:absence.sessionId,assignedOn:t.assignedOn});
  }
  return candidates.sort((a,b)=>a.date.localeCompare(b.date)||a.sourceId.localeCompare(b.sourceId));
}
