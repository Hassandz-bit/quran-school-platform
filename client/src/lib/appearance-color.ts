export type HslColor = { hue: number; saturation: number; lightness: number };
const clamp = (value: number, max = 100) => Math.max(0, Math.min(max, Number.isFinite(value) ? value : 0));
export const normalizeHex = (value: unknown): string | null =>
  typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value.toUpperCase() : null;

export function hslToHex({ hue, saturation, lightness }: HslColor): string {
  const h = ((Number.isFinite(hue) ? hue : 0) % 360 + 360) % 360 / 60;
  const s = clamp(saturation) / 100, l = clamp(lightness) / 100;
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(h % 2 - 1)), m = l - c / 2;
  const rgb = h < 1 ? [c,x,0] : h < 2 ? [x,c,0] : h < 3 ? [0,c,x] : h < 4 ? [0,x,c] : h < 5 ? [x,0,c] : [c,0,x];
  return "#" + rgb.map(v => Math.round((v+m)*255).toString(16).padStart(2,"0")).join("").toUpperCase();
}
export function hexToHsl(value: string): HslColor {
  const hex = normalizeHex(value) ?? "#17663B";
  const [r,g,b] = [1,3,5].map(i => parseInt(hex.slice(i,i+2),16)/255);
  const max = Math.max(r,g,b), min = Math.min(r,g,b), delta = max-min, l=(max+min)/2;
  const h = delta === 0 ? 0 : max===r ? ((g-b)/delta+6)%6 : max===g ? (b-r)/delta+2 : (r-g)/delta+4;
  return {hue:h*60,saturation:delta===0?0:delta/(1-Math.abs(2*l-1))*100,lightness:l*100};
}
export function wheelColor(x: number, y: number, lightness: number, previousHue = 0): HslColor {
  const radius = Math.hypot(x,y);
  return {hue:radius<0.0001?previousHue:(Math.atan2(x,-y)*180/Math.PI+360)%360,saturation:clamp(radius*100),lightness:clamp(lightness)};
}
function mix(a:string,b:string,ratio:number):string {
  return "#"+[1,3,5].map(i=>Math.round(parseInt(a.slice(i,i+2),16)*(1-ratio)+parseInt(b.slice(i,i+2),16)*ratio).toString(16).padStart(2,"0")).join("").toUpperCase();
}
function luminance(hex:string):number {
  const rgb=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
  return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;
}
export function colorContrast(a:string,b:string):number {
  const x=luminance(a),y=luminance(b);
  return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);
}
function readable(base:string,foreground:string,toward:string,min=4.7):string {
  for(let i=0;i<=100;i++){const candidate=mix(base,toward,i/100);if(colorContrast(candidate,foreground)>=min)return candidate;}
  return toward;
}
export function customPalette(value:unknown) {
  const base=normalizeHex(value)??"#17663B";
  return {
    primary:readable(base,"#FFFFFF","#000000"),
    darkPrimary:readable(base,"#151B21","#FFFFFF"),
    sidebar:mix(base,"#10151C",.78),
    background:mix(base,"#FFFFFF",.96),
    ink:mix(base,"#10151C",.85),
    soft:mix(base,"#FFFFFF",.86),
  };
}
