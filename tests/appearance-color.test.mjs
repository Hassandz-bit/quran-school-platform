import test from "node:test";
import assert from "node:assert/strict";
import { normalizeHex,hslToHex,hexToHsl,wheelColor,customPalette,colorContrast } from "../client/src/lib/appearance-color.ts";
test("hex validation and HSL round-trip",()=>{
 assert.equal(normalizeHex("#aBc123"),"#ABC123");
 for(const value of ["#fff","red","#1234567","url(x)",null,42])assert.equal(normalizeHex(value),null);
 for(const value of ["#FFFFFF","#000000","#FF0000","#00FF00","#0000FF","#17663B","#F01290","#888888"])assert.equal(hslToHex(hexToHsl(value)),value);
});
test("wheel orientation, center and clamp",()=>{
 assert.equal(hslToHex(wheelColor(0,-1,50)),"#FF0000");
 assert.equal(hslToHex(wheelColor(1,0,50)),"#80FF00");
 assert.equal(hslToHex(wheelColor(0,1,50)),"#00FFFF");
 assert.equal(wheelColor(2,0,50).saturation,100);
 assert.deepEqual(wheelColor(0,0,60,42),{hue:42,saturation:0,lightness:60});
});
test("generated themes maintain readable contrast for sampled colors, including extremes",()=>{
 const inputs=["#FFFFFF","#000000","#FFFF00","#00FFFF","#FF0000","#0000FF","#999999"];
 for(let hue=0;hue<360;hue+=15)for(const saturation of [0,25,50,100])for(const lightness of [0,10,50,90,100])inputs.push(hslToHex({hue,saturation,lightness}));
 for(const input of inputs){const p=customPalette(input);assert.ok(colorContrast(p.primary,"#FFFFFF")>=4.5,input);assert.ok(colorContrast(p.darkPrimary,"#151B21")>=4.5,input);assert.ok(colorContrast(p.sidebar,"#FFFFFF")>=4.5,input);assert.ok(colorContrast(p.ink,p.background)>=4.5,input);assert.ok(colorContrast(p.ink,p.soft)>=4.5,input);}
});
