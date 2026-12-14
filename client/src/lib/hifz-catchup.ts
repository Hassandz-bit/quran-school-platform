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
