import { createContext, useContext } from "react";

export type ParentSection = "today" | "attendance" | "quran" | "hifz" | "recitation" | "revision" | "assessment" | "quran-map" | "assignments" | "school" | "finance";

export const ParentNavigationContext = createContext<{
  section: ParentSection;
  setSection: (section: ParentSection) => void;
} | null>(null);

export function useParentNavigation() {
  const context = useContext(ParentNavigationContext);
  if (!context) throw new Error("Parent navigation must be inside ParentShell");
  return context;
}
