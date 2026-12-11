import test from "node:test";
import assert from "node:assert/strict";
import { defaultAppearance,normalizeAppearance,resolveMode,readAppearance,palettes,fonts } from "../client/src/lib/appearance.ts";
test("invalid or old preferences fall back to safe defaults",()=>{
 assert.deepEqual(normalizeAppearance(null),defaultAppearance);
 assert.deepEqual(normalizeAppearance({mode:"other",palette:"invalid",font:"invalid",buttons:"bad",icons:"bad",scale:NaN,motion:1}),defaultAppearance);
 assert.deepEqual(readAppearance({getItem:()=>"{bad json"}),defaultAppearance);
 assert.deepEqual(readAppearance({getItem:()=>{throw Error("blocked")}}),defaultAppearance);
});
test("appearance preferences roundtrip and scale is bounded",()=>{
 const p={mode:"system",palette:"royal",customColor:"#17663B",font:"plex",scale:115,buttons:"pill",icons:"bold",motion:false};
 assert.deepEqual(readAppearance({getItem:()=>JSON.stringify(p)}),p);
 assert.equal(normalizeAppearance({scale:1000}).scale,120);
 assert.equal(normalizeAppearance({scale:0}).scale,90);
 assert.equal(normalizeAppearance({scale:107}).scale,105);
 assert.equal(resolveMode("system",true),"dark");
 assert.equal(resolveMode("system",false),"light");
 assert.equal(resolveMode("light",true),"light");
});
function luminance(hex){
 const channels=hex.slice(1).match(/../g).map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
 return channels[0]*.2126+channels[1]*.7152+channels[2]*.0722;
}
const contrast=(a,b)=>(Math.max(luminance(a),luminance(b))+.05)/(Math.min(luminance(a),luminance(b))+.05);
test("all six palettes keep readable foreground on primary and sidebar",()=>{
 assert.equal(palettes.length,6);assert.equal(fonts.length,5);
 for(const p of palettes){
  assert.ok(contrast(p.primary,"#ffffff")>=4.5,p.id+" light primary");
  assert.ok(contrast(p.darkPrimary,"#151b21")>=4.5,p.id+" dark primary");
  assert.ok(contrast(p.sidebar,"#ffffff")>=4.5,p.id+" sidebar");
  assert.ok(contrast(p.ink,p.background)>=4.5,p.id+" body");
 }
});

test("custom color persists without breaking old preferences",()=>{
 assert.equal(normalizeAppearance({palette:"custom",customColor:"#abc123"}).customColor,"#ABC123");
 assert.equal(normalizeAppearance({palette:"custom",customColor:"url(evil)"}).customColor,defaultAppearance.customColor);
 assert.equal(normalizeAppearance({palette:"royal"}).palette,"royal");
 assert.equal(normalizeAppearance({palette:"royal"}).customColor,defaultAppearance.customColor);
 assert.deepEqual(readAppearance({getItem:()=>JSON.stringify({palette:"custom",customColor:"#FF0099"})}),{...defaultAppearance,palette:"custom",customColor:"#FF0099"});
});
