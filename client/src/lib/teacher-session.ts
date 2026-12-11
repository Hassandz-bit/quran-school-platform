export type SessionClass = { id: string; branchId: string; canManage: boolean };

export function sessionDateFromSearch(search: string, fallback: string): string {
  const date = new URLSearchParams(search).get("date");
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return fallback;
  const parsed = new Date(date + "T00:00:00Z");
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date ? date : fallback;
}

/** A scoped session link must never silently switch to another class. */
export function selectSessionClass<T extends SessionClass>(classes: readonly T[], search: string): T | undefined {
  const params = new URLSearchParams(search);
  const requested = classes.find(item => item.id === params.get("classId") && item.branchId === params.get("branchId"));
  return params.get("session") === "1" ? (requested?.canManage ? requested : undefined) : requested ?? classes[0];
}

export function sessionHref(path: "/attendance/session" | "/attendance" | "/memorization" | "/memorization/hifz" | "/memorization/recitation" | "/memorization/revision" | "/memorization/assessment" | "/memorization/group" | "/memorization/student-card", branchId: string, classId: string, date: string): string {
  return path + "?" + new URLSearchParams({ session: "1", branchId, classId, date }).toString();
}
