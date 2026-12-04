import { useEffect, useState } from "react";
import { Building2 } from "lucide-react";

type Props = {
  name: string;
  logoUrl?: string | null;
  size?: "sm" | "md" | "lg";
  light?: boolean;
  className?: string;
};

/** Keep the school name visible even if its public logo cannot be loaded. */
export default function SchoolIdentity({ name, logoUrl, size = "md", light = false, className = "" }: Props) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [logoUrl]);
  const dimensions = size === "lg" ? "size-20" : size === "sm" ? "size-9" : "size-12";
  return (
    <div className={`flex min-w-0 items-center gap-3 ${className}`}>
      <span className={`grid ${dimensions} shrink-0 place-items-center overflow-hidden rounded-2xl border border-[#D5E4D9] bg-white p-1.5 shadow-sm`}>
        {logoUrl && !failed ? (
          <img src={logoUrl} alt="" aria-hidden="true" onError={() => setFailed(true)} className="h-full w-full object-contain" />
        ) : (
          <Building2 aria-hidden="true" className="h-1/2 w-1/2 text-[#17663B]" />
        )}
      </span>
      <span className={`min-w-0 break-words font-extrabold leading-snug ${size === "lg" ? "text-2xl" : size === "sm" ? "text-sm" : "text-base"} ${light ? "text-white" : "text-[#173B2D]"}`}>
        {name}
      </span>
    </div>
  );
}
