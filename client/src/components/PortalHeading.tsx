import { cn } from "@/lib/utils";

export default function PortalHeading({portal,windowLabel,light=false}:{portal?:string;windowLabel:string;light?:boolean}){
 const fullTitle=portal&&portal!==windowLabel?portal+" - "+windowLabel:windowLabel;
 return <span data-testid="portal-window-heading" aria-live="polite" aria-atomic="true" title={fullTitle}
  className={cn("block min-w-0 max-w-full whitespace-normal break-words text-xs leading-snug font-extrabold md:text-sm",light?"text-white":"text-[#173B2D]")}>
  {portal&&portal!==windowLabel?<>{portal}<span aria-hidden="true" className="opacity-60"> - </span><span className={light?"text-[#F3D990]":"text-[#17663B]"}>{windowLabel}</span></>:windowLabel}
 </span>;
}
