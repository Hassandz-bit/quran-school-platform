import type { PaperCandidate, PaperField } from "./paper-local-scan";
import { reviewedCandidateValue } from "./paper-local-scan";
import { getEducationYearOptions, type EducationLevel, type GuardianRelation } from "./students";

export type PaperValues = Partial<Record<PaperField, string>>;
export type EnrollmentValues = Omit<PaperValues, "guardianRelation" | "educationLevel"> & {
  guardianRelation?: GuardianRelation | "";
  educationLevel?: EducationLevel | "";
};

export const relations: Record<GuardianRelation, [string, string]> = {
  father: ["الأب", "Father"], mother: ["الأم", "Mother"], brother: ["الأخ", "Brother"],
  sister: ["الأخت", "Sister"], uncle: ["العم أو الخال", "Uncle"], aunt: ["العمة أو الخالة", "Aunt"],
  grandfather: ["الجد", "Grandfather"], grandmother: ["الجدة", "Grandmother"], other: ["أخرى", "Other"],
};
export const levels: Record<EducationLevel, [string, string]> = {
  primary: ["ابتدائي", "Primary"], middle: ["متوسط", "Middle school"],
  secondary: ["ثانوي", "Secondary"], university: ["جامعي", "University"],
};

function key(raw: string) {
  return raw.normalize("NFKC").toLowerCase().trim().replace(/\s+/g, " ")
    .replace(/[\u064b-\u065f\u0670\u0640]/g, "").replace(/[أإآ]/g, "ا").replace(/^ال/, "");
}
function exactOption<K extends string>(options: Record<K, [string, string]>, text: string) {
  const value = key(text);
  return (Object.keys(options) as K[]).find(k => k === value || options[k].some(v => key(v) === value));
}

// Written years may include the stage in the same box. Only parse whole,
// known phrases, never a partial match inside a class or school name.
function studyPhrase(raw: string) {
  const words = key(raw).replace(/^سنة\s+/, "").split(" ");
  const end = words[words.length - 1] ?? "";
  const level = exactOption(levels, end);
  if (level) words.pop();
  if (words.length !== 1) return {};
  const order = ["اولى", "ثانية", "ثالثة", "رابعة", "خامسة", "سادسة", "سابعة", "ثامنة", "تاسعة", "عاشرة"];
  const index = order.indexOf(key(words[0])) + 1;
  const year = index ? String(index) : reviewedCandidateValue("educationYear", words[0]);
  if (!year || (level && !getEducationYearOptions(level).includes(Number(year)))) return {};
  return { level, year };
}

const printed = new Set([
  "الاسم", "اللقب", "الاسم الأول", "اسم العائلة", "بيانات التلميذ", "بيانات الطالب",
  "اسم ولقب ولي الأمر", "اسم ولي الأمر", "الاسم الكامل لولي الأمر", "بيانات ولي الأمر",
  "المهنة", "المؤسسة التعليمية السابقة", "المؤسسة السابقة", "صلة القرابة", "التاريخ", "تاريخ الميلاد",
  "first name", "last name", "guardian name", "guardian full name", "previous school", "occupation",
].map(key));

// For direct transcription validate formats only. Never autocorrect the spelling
// of a name or guess a relationship, date, or digit from a similar answer.
export function formValue(field: PaperField, text: string) {
  if (field === "guardianRelation") {
    const v = key(text);
    if (["عم", "خال"].includes(v)) return "uncle";
    if (["عمة", "خالة"].includes(v)) return "aunt";
    return exactOption(relations, text) ?? "";
  }
  if (field === "educationLevel") return exactOption(levels, text) ?? studyPhrase(text).level ?? "";
  if (field === "educationYear") return studyPhrase(text).year ?? "";
  return reviewedCandidateValue(field, text);
}

export function suggestedValue(item: PaperCandidate) {
  if (item.unavailable || !item.hasInk || !item.text || item.confidence === null ||
      !Number.isFinite(item.confidence) || item.confidence < 75 || printed.has(key(item.text))) return "";
  const value = formValue(item.field, item.text);
  if (item.field === "guardianPhone" && value.replace(/\D/g, "").length < 8) return "";
  return value;
}

export function registrationDraft(candidates: PaperCandidate[]): PaperValues {
  const draft: PaperValues = {};
  for (const item of candidates) {
    const value = suggestedValue(item);
    if (value) draft[item.field] = value;
  }
  for (const item of candidates) {
    if ((item.field !== "educationYear" && item.field !== "educationLevel") || !draft[item.field]) continue;
    const { year, level } = studyPhrase(item.text);
    if (!year || !level || (draft.educationLevel && draft.educationLevel !== level) ||
        (draft.educationYear && draft.educationYear !== year)) continue;
    draft.educationLevel = level;
    draft.educationYear = year;
  }
  return draft;
}

export function enrollmentValues(raw: PaperValues): EnrollmentValues {
  const { guardianRelation, educationLevel, educationYear, ...fields } = raw;
  const result: EnrollmentValues = {};
  for (const [field, text] of Object.entries(fields)) {
    const name = field as keyof typeof fields;
    result[name] = formValue(name, text);
  }
  if (guardianRelation !== undefined) result.guardianRelation = formValue("guardianRelation", guardianRelation) as GuardianRelation | "";
  if (educationLevel !== undefined) result.educationLevel = exactOption(levels, educationLevel) ?? "";
  if (educationYear !== undefined) {
    const year = formValue("educationYear", educationYear);
    // The compact form has a handwritten year beside a multiple-choice stage.
    result.educationYear = !result.educationLevel || getEducationYearOptions(result.educationLevel).includes(Number(year))
      ? year : "";
  }
  return result;
}
