import {Bell,Volume2,VolumeX} from "lucide-react";
import {useLocale} from "@/contexts/LocaleContext";
export default function PortalNotificationControls({count,onOpen,soundEnabled,toggleSound,soundAvailable}:{count:number;onOpen:()=>void;soundEnabled:boolean;toggleSound:()=>void;soundAvailable:boolean}){
 const {t,locale}=useLocale();
 const soundLabel=locale==="ar"?(soundEnabled?"إيقاف صوت الإشعارات":"تفعيل صوت الإشعارات"):(soundEnabled?"Mute notification sound":"Enable notification sound");
 const label=t("parent.notifications");
 return <div className="flex shrink-0 items-center gap-0.5">
  <button type="button" onClick={onOpen} title={label} aria-label={label+(count?" ("+count+")":"")} className="relative grid size-10 shrink-0 place-items-center rounded-lg hover:bg-current/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current">
   <Bell size={20} aria-hidden="true"/>{count>0&&<span aria-hidden="true" className="absolute -end-1 -top-1 min-w-5 rounded-full bg-[#E3B854] px-1 text-center text-[10px] font-bold leading-5 text-[#173B2D]">{count>99?"99+":count}</span>}
  </button>
  {soundAvailable&&<button type="button" title={soundLabel} aria-label={soundLabel} aria-pressed={soundEnabled} onClick={toggleSound} className="grid size-9 shrink-0 place-items-center rounded-lg hover:bg-current/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current">{soundEnabled?<Volume2 size={18} aria-hidden="true"/>:<VolumeX size={18} aria-hidden="true"/>}</button>}
 </div>;
}
