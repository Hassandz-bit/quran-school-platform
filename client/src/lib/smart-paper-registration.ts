export const SMART_PAPER_VERSION = "QOS-PAPER-V1";
export const SMART_PAPER_MAX_BYTES = 10 * 1024 * 1024;
export const smartPaperCopy = {
 ar: {
  title: "التسجيل الذكي بالاستمارة", back: "العودة إلى الطلاب", print: "طباعة أو حفظ PDF", paper: "استمارة تسجيل تلميذ", school: "المدرسة", instructions: "تكتب البيانات بخط واضح وبقلم داكن، وتلصق الصورة داخل الإطار. صفحة واحدة لكل تلميذ.", photo: "صورة التلميذ (35 × 45 مم)", student: "بيانات التلميذ", guardian: "بيانات ولي الأمر", first: "الاسم *", last: "اللقب *", birth: "تاريخ الميلاد (يوم / شهر / سنة) *", gender: "الجنس *", male: "ذكر", female: "أنثى", education: "الطور الدراسي", year: "السنة الدراسية", previous: "المؤسسة التعليمية السابقة", name: "اسم ولقب ولي الأمر *", relation: "صلة القرابة *", phone: "رقم الهاتف *", email: "البريد الإلكتروني للدعوة (حروف لاتينية واضحة)", job: "المهنة", office: "خاص بالإدارة", branch: "الفرع *", cohort: "الحلقة", start: "تاريخ بدء الدراسة *", signature: "إمضاء ولي الأمر", date: "التاريخ", declaration: "أؤكد صحة البيانات، وأوافق على استخدامها لتسجيل التلميذ والتواصل معي بشأن دراسته. يمكن إرسال دعوة تفعيل حسابي إلى البريد المحدد بعد مراجعة الإدارة.", privacy: "وثيقة سرية. لا تكتب كلمات مرور. تحفظ المدرسة البيانات وفق سياسة الخصوصية المعتمدة.", intake: "معاينة الاستمارة الممسوحة", select: "اختيار PDF", clear: "إزالة الملف", open: "فتح الملف للمعاينة", pending: "التعرف الآلي على الخط اليدوي غير متاح بعد. يمكن اعتماد التسجيل بواسطة المراجعة والإدخال اليدوي، ثم أرشفة الاستمارة وإرسال الدعوة بعد الموافقة.", local: "يبقى الملف على جهازك حتى اعتماد التسجيل. بعد إنشاء الطالب، يُرفع إلى وثائقه الخاصة. الحد 10 ميغابايت.", invalid: "اختر ملف PDF صالحًا لا يتجاوز 10 ميغابايت.", manual: "متابعة التسجيل اليدوي", formCode: "إصدار النموذج", formId: "رقم الاستمارة (الإدارة)", photoHint: "لا تغطِّ حدود الإطار", emailHint: "اكتب عنوان البريد كاملاً وتأكد من صحته", preview: "معاينة نموذج A4"
 },
 en: {
  title: "Smart paper registration", back: "Back to students", print: "Print or save PDF", paper: "Student registration form", school: "School", instructions: "Write clearly in dark ink and attach the photo inside the frame. One page per student.", photo: "Student photo (35 × 45 mm)", student: "Student details", guardian: "Guardian details", first: "First name *", last: "Last name *", birth: "Birth date (day / month / year) *", gender: "Gender *", male: "Male", female: "Female", education: "Education level", year: "School year", previous: "Previous school", name: "Guardian full name *", relation: "Relationship *", phone: "Phone number *", email: "Invitation email (clear Latin characters)", job: "Occupation", office: "Registration office only", branch: "Branch *", cohort: "Class", start: "Study start date *", signature: "Guardian signature", date: "Date", declaration: "I confirm these details are accurate and agree to their use for student registration and school communication. A guardian account invitation may be sent to the specified email after staff review.", privacy: "Confidential document. Do not enter passwords. The school protects these details under its privacy policy.", intake: "Preview scanned form", select: "Choose PDF", clear: "Remove file", open: "Open file for preview", pending: "Handwriting OCR is not available yet. Staff can review and transcribe the form, register the student, archive the PDF, and invite the guardian with approval.", local: "The file stays on this device until staff approves registration; then it is archived privately for the student. Maximum 10 MB.", invalid: "Choose a valid PDF no larger than 10 MB.", manual: "Continue manual registration", formCode: "Template version", formId: "Form number (office)", photoHint: "Keep frame edges visible", emailHint: "Write the complete email address and verify it", preview: "A4 template preview"
 }
} as const;

import { buildStudentInsert, type StudentFormValues } from "./students";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseClient } from "./supabase";

export function normalizePaperName(value: string): string {
 return value.normalize("NFKC").replace(/[\u064B-\u065F\u0670\u0640]/g, "").replace(/\s+/g, " ").trim().toLocaleLowerCase();
}

export async function findPaperDuplicateStudent(schoolId: string, values: StudentFormValues, client: SupabaseClient = getSupabaseClient()): Promise<string | null> {
 const {data,error}=await client.from("students")
  .select("id,first_name,last_name,birth_date")
  .eq("school_id",schoolId).eq("birth_date",values.birthDate).limit(501);
 if(error) throw error;
 // Incomplete searches must fail closed; do not declare a student unique on a truncated sample.
 if((data??[]).length>500) throw new Error("duplicate_search_incomplete");
 const first=normalizePaperName(values.firstName),last=normalizePaperName(values.lastName);
 return (data??[]).find(row=>normalizePaperName(String(row.first_name))===first && normalizePaperName(String(row.last_name))===last)?.id??null;
}

export function validPaperGuardianInvite(email: string, confirmation: string, approved: boolean): boolean {
 const normalized=email.trim().toLowerCase();
 return approved && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized) && normalized===confirmation.trim().toLowerCase();
}

export async function isSmartPaperPdf(file: File): Promise<boolean> {
 if (!file.size || file.size > SMART_PAPER_MAX_BYTES || !/\.pdf$/i.test(file.name)) return false;
 if (file.type && file.type !== "application/pdf" && file.type !== "application/octet-stream") return false;
 try {
  const header = new Uint8Array(await file.slice(0, 5).arrayBuffer());
  if (header.length !== 5 || !header.every((byte, i) => byte === [37,80,68,70,45][i])) return false;
  const tail = await file.slice(Math.max(0, file.size - 4096)).text();
  if (!tail.includes("%%EOF")) return false;
  const scan = await file.text();
  // This is an initial rejection filter, not a replacement for a hardened server PDF parser.
  if (/\/(?:Encrypt|JavaScript|JS|Launch|EmbeddedFile)\b/i.test(scan)) return false;
  return true;
 } catch { return false; }
}

export class PaperDuplicateStudentError extends Error {
 constructor(public readonly studentId: string) { super("paper_student_duplicate"); this.name="PaperDuplicateStudentError"; }
}

export async function paperPdfDigest(file: File): Promise<string> {
 if (!(await isSmartPaperPdf(file))) throw new Error("invalid_paper_pdf");
 const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256",await file.arrayBuffer()));
 return Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
}

export function paperSubmissionIdFromDigest(digest: string): string {
 if (!/^[0-9a-f]{64}$/.test(digest)) throw new Error("invalid_paper_hash");
 const parts = digest.slice(0,32).split("");
 // Deterministic UUID with RFC 4122 v4 version and variant bits; no document bytes are sent.
 parts[12]="4";
 parts[16]=((parseInt(parts[16],16)&3)|8).toString(16);
 return [parts.slice(0,8).join(""),parts.slice(8,12).join(""),parts.slice(12,16).join(""),parts.slice(16,20).join(""),parts.slice(20,32).join("")].join("-");
}

function samePaperStudent(row: Record<string,unknown>,values:StudentFormValues):boolean {
 return normalizePaperName(String(row.first_name))===normalizePaperName(values.firstName)
  && normalizePaperName(String(row.last_name))===normalizePaperName(values.lastName)
  && String(row.birth_date)===values.birthDate
  && String(row.guardian_email??"").trim().toLowerCase()===values.guardianEmail.trim().toLowerCase();
}

export async function registerPaperStudent(
 schoolId: string, values: StudentFormValues, submissionId: string, client: SupabaseClient=getSupabaseClient(),
):Promise<string> {
 const base=()=>client.from("students").select("id,first_name,last_name,birth_date,guardian_email").eq("school_id",schoolId).eq("paper_submission_id",submissionId).maybeSingle();
 const prior=await base();
 if(prior.error) throw prior.error;
 if(prior.data) {
  if(!samePaperStudent(prior.data as Record<string,unknown>,values))throw new Error("paper_submission_conflict");
  return String(prior.data.id);
 }
 const duplicateId=await findPaperDuplicateStudent(schoolId,values,client);
 if(duplicateId)throw new PaperDuplicateStudentError(duplicateId);
 const {data,error}=await client.from("students").insert({...buildStudentInsert(schoolId,values),paper_submission_id:submissionId}).select("id").single();
 if(data?.id && !error) return String(data.id);
 // The INSERT may have committed even if the client lost the response. Retry only the scoped lookup.
 const after=await base();
 if(!after.error&&after.data) {
  if(!samePaperStudent(after.data as Record<string,unknown>,values))throw new Error("paper_submission_conflict");
  return String(after.data.id);
 }
 throw error??after.error??new Error("paper_registration_uncertain");
}
