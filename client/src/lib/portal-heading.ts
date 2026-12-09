import { translate, type AppLocale } from "./locale.ts";
import { getCurrentPageLabel, type AppNavigationItem } from "./app-navigation.ts";
import type { ParentSection } from "../components/ParentNavigationContext";

export const parentSectionLabels: Record<ParentSection, readonly [string,string]> = {
 today:["محصلة اليوم","Today's summary"], attendance:["الحضور والانضباط","Attendance and discipline"],
 quran:["الملخص الذكي","Smart summary"], hifz:["حفظ الجديد","New memorization"],
 recitation:["التسميع الجديد","New recitation"], revision:["المراجعة","Revision"],
 assessment:["التقييمات","Assessments"], "quran-map":["خريطة التقييم القرآني","Quran assessment map"],
 assignments:["التكليفات","Assignments"], school:["المسار الدراسي","School track"], finance:["المستحقات","Fees"],
};
export function getParentWindowLabel(path:string,section:ParentSection,locale:AppLocale):string{
 if(path==="/parent/excellence-certificates")return locale==="ar"?"شهادات أبنائي":"My children’s certificates";
 if(path==="/parent/notifications")return translate(locale,"parent.notifications");
 if(/^\/parent\/students\/[^/?]+/.test(path))return parentSectionLabels[section][locale==="ar"?0:1];
 return translate(locale,"parent.children");
}
export function getStaffPortalHeading(path:string,navigation:readonly AppNavigationItem[],roles:readonly string[],isSchoolAdmin:boolean,locale:AppLocale):{portal?:string;window:string}{
 const teacherOnly=roles.includes("teacher")&&!isSchoolAdmin&&!roles.includes("academic_supervisor")&&!roles.includes("branch_manager");
 let window=getCurrentPageLabel(path,navigation);
 if(teacherOnly&&path==="/memorization")window=translate(locale,"nav.memorization");
 return {portal:teacherOnly?translate(locale,"teacher.title"):undefined,window};
}
