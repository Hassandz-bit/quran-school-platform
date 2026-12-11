import { normalizeHex } from "./appearance-color.ts";
export const APPEARANCE_KEY="quranos.appearance.v1";
export const palettes=[
 {id:"emerald",ar:"الزمرد",en:"Emerald",primary:"#17663B",darkPrimary:"#80D8A2",sidebar:"#123B2C",background:"#F7F8F3",ink:"#173B2D",soft:"#EAF3EC"},
 {id:"ocean",ar:"أزرق المحيط",en:"Ocean",primary:"#185B98",darkPrimary:"#8CC9FF",sidebar:"#163954",background:"#F1F6FC",ink:"#18334C",soft:"#E0EDF9"},
 {id:"royal",ar:"البنفسجي الملكي",en:"Royal violet",primary:"#67418D",darkPrimary:"#C6ABF7",sidebar:"#382650",background:"#F7F3FC",ink:"#35264A",soft:"#ECE3F7"},
 {id:"desert",ar:"رمال الصحراء",en:"Desert sand",primary:"#805324",darkPrimary:"#F3C58D",sidebar:"#49341F",background:"#FAF6EE",ink:"#48331D",soft:"#F0E5D4"},
 {id:"rose",ar:"ورد الأندلس",en:"Andalusian rose",primary:"#963C5A",darkPrimary:"#F6A7C0",sidebar:"#532D40",background:"#FCF3F6",ink:"#4C2637",soft:"#F8E1EA"},
 {id:"graphite",ar:"الغرافيت",en:"Graphite",primary:"#43546A",darkPrimary:"#B4C7E0",sidebar:"#243041",background:"#F3F5F8",ink:"#243041",soft:"#E3E8EE"},
] as const;
export const fonts=[
 {id:"cairo",ar:"القاهرة",en:"Cairo",family:'"Cairo", Tahoma, sans-serif'},
 {id:"kufi",ar:"الكوفي",en:"Noto Kufi Arabic",family:'"Noto Kufi Arabic", Tahoma, sans-serif'},
 {id:"tajawal",ar:"تجوال",en:"Tajawal",family:'"Tajawal", "Cairo", Tahoma, sans-serif'},
 {id:"plex",ar:"آي بي إم العربي",en:"IBM Plex Sans Arabic",family:'"IBM Plex Sans Arabic", "Cairo", Tahoma, sans-serif'},
 {id:"system",ar:"خط الجهاز",en:"System font",family:'Tahoma, Arial, sans-serif'}
] as const;
export type Appearance={
 mode:"light"|"dark"|"system";
 palette:typeof palettes[number]["id"]|"custom";
 customColor:string;
 font:typeof fonts[number]["id"];
 scale:number;
 buttons:"rounded"|"pill"|"square";
 icons:"outline"|"bold"|"soft";
 motion:boolean;
};
export const defaultAppearance:Appearance={mode:"light",palette:"emerald",customColor:"#17663B",font:"cairo",scale:100,buttons:"rounded",icons:"outline",motion:true};
export function normalizeAppearance(value:unknown):Appearance {
 const x=typeof value==="object"&&value!==null?value as Record<string,unknown>:{};
 const choice=<T extends string>(v:unknown,allowed:readonly T[],fallback:T):T=>allowed.includes(v as T)?v as T:fallback;
 return {
 mode:choice(x.mode,["light","dark","system"],defaultAppearance.mode),
 palette:choice(x.palette,[...palettes.map(p=>p.id),"custom"],defaultAppearance.palette),
 customColor:normalizeHex(x.customColor)??defaultAppearance.customColor,
 font:choice(x.font,fonts.map(f=>f.id),defaultAppearance.font),
 scale:typeof x.scale==="number"&&Number.isFinite(x.scale)?Math.min(120,Math.max(90,Math.round(x.scale/5)*5)):100,
 buttons:choice(x.buttons,["rounded","pill","square"],defaultAppearance.buttons),
 icons:choice(x.icons,["outline","bold","soft"],defaultAppearance.icons),
 motion:typeof x.motion==="boolean"?x.motion:true
 };
}
export function readAppearance(storage:Pick<Storage,"getItem">):Appearance{
 try{return normalizeAppearance(JSON.parse(storage.getItem(APPEARANCE_KEY)??"null"));}catch{return {...defaultAppearance};}
}
export function resolveMode(mode:Appearance["mode"],systemDark:boolean):"light"|"dark"{return mode==="system"?(systemDark?"dark":"light"):mode;}
