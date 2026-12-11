import { customPalette } from "@/lib/appearance-color";
import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import { APPEARANCE_KEY, defaultAppearance, normalizeAppearance, readAppearance, resolveMode, type Appearance } from "@/lib/appearance";

type Theme = "light" | "dark";
interface ThemeContextType {
 theme: Theme;
 toggleTheme?: () => void;
 switchable: boolean;
 appearance: Appearance;
 setAppearance: (patch: Partial<Appearance>) => void;
 resetAppearance: () => void;
}
const customVariables={primary:"--qos-primary",darkPrimary:"--qos-dark-primary",sidebar:"--qos-sidebar",background:"--qos-bg",ink:"--qos-ink",soft:"--qos-soft"} as const;
const ThemeContext = createContext<ThemeContextType | undefined>(undefined);
interface ThemeProviderProps {
 children: React.ReactNode;
 defaultTheme?: Theme;
 switchable?: boolean;
}
export function ThemeProvider({children,defaultTheme="light",switchable=false}:ThemeProviderProps){
 const [appearance,setValue]=useState<Appearance>(()=>{if(!switchable)return {...defaultAppearance,mode:defaultTheme};try{return readAppearance(window.localStorage);}catch{return {...defaultAppearance};}});
 const [systemDark,setSystemDark]=useState(()=>typeof window!=="undefined"&&typeof window.matchMedia==="function"&&window.matchMedia("(prefers-color-scheme: dark)").matches);
 const theme=switchable?resolveMode(appearance.mode,systemDark):defaultTheme;
 useEffect(()=>{
  if(!switchable||typeof window.matchMedia!=="function")return;
  const media=window.matchMedia("(prefers-color-scheme: dark)");
  const change=()=>setSystemDark(media.matches);
  change();if(media.addEventListener){media.addEventListener("change",change);return()=>media.removeEventListener("change",change);}
  media.addListener(change);return()=>media.removeListener(change);
 },[switchable]);
 useEffect(()=>{
  const root=document.documentElement;
  root.classList.toggle("dark",theme==="dark");
  if(!switchable)return;
  root.dataset.qosAppearance="on";
  root.dataset.qosPalette=appearance.palette;
  root.dataset.qosFont=appearance.font;
  root.dataset.qosButtons=appearance.buttons;
  root.dataset.qosIcons=appearance.icons;
  root.dataset.qosMotion=appearance.motion?"on":"off";
  root.style.setProperty("--qos-scale",String(appearance.scale/100));
  const colors=customPalette(appearance.customColor);
  for(const key of Object.keys(customVariables) as (keyof typeof customVariables)[]){if(appearance.palette==="custom")root.style.setProperty(customVariables[key],colors[key]);else root.style.removeProperty(customVariables[key]);}
  try{window.localStorage.setItem(APPEARANCE_KEY,JSON.stringify(appearance));}catch{/* private browsing */}
 },[theme,appearance,switchable]);
 useEffect(()=>{
  if(!switchable||!["tajawal","plex"].includes(appearance.font))return;
  const family=appearance.font==="tajawal"?"Tajawal":"IBM+Plex+Sans+Arabic";
  const link=document.createElement("link");link.rel="stylesheet";link.href="https://fonts.googleapis.com/css2?family="+family+":wght@400;500;600;700&display=swap";document.head.appendChild(link);
  return()=>link.remove();
 },[switchable,appearance.font]);
 useEffect(()=>()=>{
  const root=document.documentElement;
  for(const key of ["qosAppearance","qosPalette","qosFont","qosButtons","qosIcons","qosMotion"])delete root.dataset[key];
  root.style.removeProperty("--qos-scale");
  for(const variable of Object.values(customVariables))root.style.removeProperty(variable);
 },[]);
 const setAppearance=useCallback((patch:Partial<Appearance>)=>{if(switchable)setValue(prev=>normalizeAppearance({...prev,...patch}));},[switchable]);
 const resetAppearance=useCallback(()=>{if(switchable)setValue({...defaultAppearance});},[switchable]);
 const toggleTheme=switchable?()=>setAppearance({mode:theme==="light"?"dark":"light"}):undefined;
 return <ThemeContext.Provider value={{theme,toggleTheme,switchable,appearance,setAppearance,resetAppearance}}>{children}</ThemeContext.Provider>;
}
export function useTheme(){
 const context=useContext(ThemeContext);
 if(!context)throw new Error("useTheme must be used within ThemeProvider");
 return context;
}
