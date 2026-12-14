export const studyActivities = ["new_hifz", "new_memorization", "near_revision", "distant_revision"] as const;
export type StudyActivity = (typeof studyActivities)[number];
export type StudyMode = "group" | "individual";
export type StudyModes = Record<StudyActivity, StudyMode>;

export function uniformModes(value: StudyMode): StudyModes {
  return { new_hifz: value, new_memorization: value, near_revision: value, distant_revision: value };
}
export function isStudyActivity(key: string): key is StudyActivity {
  return (studyActivities as readonly string[]).includes(key);
}
export function isStudyModes(raw: unknown): raw is StudyModes {
  if (!raw || typeof raw !== "object" || Object.keys(raw).length !== studyActivities.length) return false;
  const data = raw as Record<string, unknown>;
  return studyActivities.every((k) => data[k] === "individual" || data[k] === "group");
}
// Unconfigured classes retain the original individual/group controls. Catch-up
// attempts and edits always address a specific student's documented record.
export function studyMode(modes: StudyModes | null | undefined, activity: string): StudyMode | undefined {
  return modes && isStudyActivity(activity) ? modes[activity] : undefined;
}

export type Bounds = { surah: string; start: string; end: string };
export type PrintedBounds = { surah: number; start: number; end: number };
export function toBounds(p: PrintedBounds): Bounds {
  return { surah: String(p.surah), start: String(p.start), end: String(p.end) };
}
export function effectivePassage<T extends Bounds>(
  individual: T,
  mode: StudyMode | undefined,
  shared?: Bounds,
  approved?: PrintedBounds,
): T {
  if (mode !== "group") return individual;
  const range = approved ? toBounds(approved) : shared;
  return { ...individual, surah: range?.surah ?? "", start: range?.start ?? "", end: range?.end ?? "" };
}
