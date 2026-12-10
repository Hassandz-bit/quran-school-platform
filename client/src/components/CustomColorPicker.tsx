import { useState, type PointerEvent } from "react";
import { hexToHsl,hslToHex,normalizeHex,wheelColor,customPalette,type HslColor } from "@/lib/appearance-color";

type Props={value:string;onChange:(color:string)=>void;ar:boolean};

export default function CustomColorPicker({value,onChange,ar}:Props){
 const tr=(a:string,b:string)=>ar?a:b;
 const [hsl,setHsl]=useState<HslColor>(()=>hexToHsl(value));
 const [hex,setHex]=useState(value);
 const [invalid,setInvalid]=useState(false);
 const update=(next:HslColor)=>{const color=hslToHex(next);setHsl(next);setHex(color);setInvalid(false);onChange(color);};
 const applyHex=()=>{const color=normalizeHex(hex.trim());if(!color){setInvalid(true);return;}setHsl(hexToHsl(color));setHex(color);setInvalid(false);onChange(color);};
 const point=(e:PointerEvent<HTMLDivElement>)=>{const rect=e.currentTarget.getBoundingClientRect();const r=Math.min(rect.width,rect.height)/2;if(r<=0)return;update(wheelColor((e.clientX-rect.left-rect.width/2)/r,(e.clientY-rect.top-rect.height/2)/r,hsl.lightness,hsl.hue));};
 const angle=hsl.hue*Math.PI/180, radius=hsl.saturation/2;
 const l=hsl.lightness;
 const colors=customPalette(value);
 return <div className="space-y-4 rounded-2xl border bg-background p-3 sm:p-4">
  <p className="text-sm font-semibold">{tr("اختر لونك من الدائرة أو اضبط الدرجات بدقة","Choose from the wheel or fine-tune the shades")}</p>
  <div className="grid min-w-0 gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:items-center">
   <div className="mx-auto w-full max-w-[220px]" dir="ltr">
    <div data-testid="appearance-color-wheel" aria-hidden="true" className="relative aspect-square w-full cursor-crosshair touch-none select-none rounded-full shadow-sm ring-1 ring-border"
     style={{background:"radial-gradient(circle closest-side, hsl(0 0% "+l+"%) 0%, transparent 100%), conic-gradient(from 0deg, hsl(0 100% "+l+"%), hsl(60 100% "+l+"%), hsl(120 100% "+l+"%), hsl(180 100% "+l+"%), hsl(240 100% "+l+"%), hsl(300 100% "+l+"%), hsl(360 100% "+l+"%))"}}
     onPointerDown={e=>{if(e.button!==0)return;e.currentTarget.setPointerCapture(e.pointerId);point(e);}} onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))point(e);}}>
     <span className="pointer-events-none absolute size-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white shadow-[0_0_0_1px_#333,0_1px_5px_#0008]" style={{left:(50+Math.sin(angle)*radius)+"%",top:(50-Math.cos(angle)*radius)+"%",background:value}}/>
    </div>
   </div>
   <div className="min-w-0 space-y-3">
    {([{key:"hue",ar:"درجة اللون",en:"Hue",max:359.9,step:.1,background:"linear-gradient(to right,red,yellow,lime,cyan,blue,magenta,red)"},{key:"saturation",ar:"التشبّع",en:"Saturation",max:100,step:1,background:"linear-gradient(to right,hsl("+hsl.hue+" 0% "+l+"%),hsl("+hsl.hue+" 100% "+l+"%))"},{key:"lightness",ar:"السطوع",en:"Lightness",max:100,step:1,background:"linear-gradient(to right,#000,hsl("+hsl.hue+" "+hsl.saturation+"% 50%),#fff)"}] as const).map(item=><label key={item.key} className="block space-y-1 text-xs font-semibold"><span className="flex justify-between gap-2"><span>{tr(item.ar,item.en)}</span><span dir="ltr" className="tabular-nums">{Math.round(hsl[item.key])}{item.key==="hue"?"°":"%"}</span></span><input type="range" dir="ltr" className="qos-color-range w-full" style={{background:item.background}} min={0} max={item.max} step={item.step} value={hsl[item.key]} onChange={e=>update({...hsl,[item.key]:Number(e.target.value)})}/></label>)}
    <label className="block space-y-1 text-xs font-semibold"><span>{tr("رمز اللون (HEX)","Color code (HEX)")}</span><div className="flex items-center gap-2" dir="ltr"><span aria-hidden="true" className="size-10 shrink-0 rounded-lg border" style={{background:value}}/><input dir="ltr" className="h-10 min-w-0 flex-1 rounded-lg border bg-card px-2 font-mono text-sm uppercase" value={hex} maxLength={7} aria-invalid={invalid} spellCheck={false} onChange={e=>{setHex(e.target.value);setInvalid(false);}} onBlur={applyHex} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();applyHex();}}}/></div></label>
    {invalid&&<p role="alert" className="text-xs text-destructive">{tr("أدخل رمزًا صحيحًا مثل #17663B","Enter a valid code such as #17663B")}</p>}
   </div>
  </div>
  <div className="space-y-2"><p className="text-xs font-semibold">{tr("درجات الثيم الناتجة","Generated theme shades")}</p><div className="flex h-9 overflow-hidden rounded-lg border" dir="ltr">{[colors.sidebar,colors.primary,value,colors.darkPrimary,colors.soft,colors.background].map((c,i)=><span key={i} className="flex-1" style={{background:c}} title={c}/>)}</div><p className="text-xs text-muted-foreground">{tr("تُضبط درجات الأزرار والخلفيات تلقائيًا للحفاظ على وضوح النصوص.","Button and background shades are adjusted automatically for readable text.")}</p></div>
 </div>;
}
