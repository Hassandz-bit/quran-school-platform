import weights from "../../../vendor/followup-digits/digits.json" with { type: "json" };

// Three 3x3 convolutions, each followed by ReLU and 2x2 max pooling.
// The model runs only on the isolated, normalized mark. No network or upload.
function block(input: Float32Array, side: number, index: number) {
  const kernel = weights[index], bias = weights[index+1], plane = side * side;
  const out = new Float32Array(bias.length * plane / 4);
  for (let c=0; c<bias.length; c++) {
    for (let y=0; y<side; y++) for (let x=0; x<side; x++) {
      let value = bias[c];
      for (let p=0; p<input.length; p+=plane) {
        const base = (c * input.length + p) / plane * 9;
        for (let dy=-1; dy<=1; dy++) {
          if (y+dy<0 || y+dy>=side) continue;
          const i=p+(y+dy)*side+x, j=base+(dy+1)*3+1;
          if(x>0) value+=input[i-1]*kernel[j-1];
          value+=input[i]*kernel[j];
          if(x+1<side) value+=input[i+1]*kernel[j+1];
        }
      }
      const dest = c*plane/4+(y>>1)*side/2+(x>>1);
      if(value>out[dest]) out[dest]=value;
    }
  }
  return out;
}

function predict(input: Float32Array, digit:boolean) {
  const features = block(block(block(input,24,0),12,2),6,4);
  const logits = weights[7].map((bias,c)=>{
    let sum=bias;
    for(let i=0;i<features.length;i++) sum+=features[i]*weights[6][c*features.length+i];
    return sum;
  });
  const best=Math.max(...logits);
  const confidence=1/logits.reduce((s,v)=>s+Math.exp(v-best),0);
  const label=logits.indexOf(best);
  if (confidence<.97) return "";
  if (digit) return label<10 ? String(label) : "";
  if (label===10) return "fail";
  if (label===11) return "skip";
  return label>=1 && label<=5 ? String(label) : "";
}

export function readLevel(ink: Uint8Array, w: number, h: number, digit=false) {
  // Reject multiple sizeable components, border strokes, dirt and dots.
  const seen=new Uint8Array(w*h), queue=new Int32Array(w*h);
  let left=w, right=-1, top=h, bottom=-1, size=0;
  for(let start=0;start<ink.length;start++){
    if(!ink[start]||seen[start])continue;
    let count=1,x1=w,y1=h,x2=-1,y2=-1;
    queue[0]=start; seen[start]=1;
    for(let k=0;k<count;k++){
      const i=queue[k],x=i%w,y=Math.floor(i/w);
      x1=Math.min(x1,x);x2=Math.max(x2,x);y1=Math.min(y1,y);y2=Math.max(y2,y);
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
        const next=i+dy*w+dx;
        if(x+dx>=0&&x+dx<w&&ink[next]&&!seen[next]){seen[next]=1;queue[count++]=next;}
      }
    }
    if (count<8) continue;
    if (size) return "";
    size=count;left=x1;right=x2;top=y1;bottom=y2;
  }
  const bw=right-left+1,bh=bottom-top+1;
  if(size<18||left===0||right>=w-1||top===0||bottom>=h-1||Math.max(bw,bh)<12)return "";
  if(!digit && bw>=bh*3.2 && bw>=14 && size>=.45*bw*bh)return "skip";
  if(bh<12||bw>bh*1.6||bw>bh*.55&&size>bw*bh*.8)return "";
  // A printed 1 with an angled flag but no foot is rare in MNIST.
  // Require a continuous narrow right stem and a short upper-left flag.
  if(bh>=22&&bw>=6&&bw<=bh*.4){
    const split=top+Math.ceil(.32*bh);
    const stem=Array.from({length:bottom-split+1},(_,i)=>ink.subarray((i+split)*w+left,(i+split)*w+right+1));
    if(stem.every(line=>line.indexOf(1)>=Math.floor(.5*bw)&&line.lastIndexOf(1)>=bw-3&&
      line.reduce((a,b)=>a+b,0)>=2)&&ink.subarray(top*w+left,top*w+right+1).indexOf(1)>=bw*.45)return "1";
  }
  const box=new Float32Array(576),scale=19/Math.max(bw,bh);
  const width=Math.max(1,Math.round(bw*scale)),height=Math.max(1,Math.round(bh*scale));
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=left+Math.floor((x+.5)*bw/width),j=top+Math.floor((y+.5)*bh/height);
    box[(y+((24-height)>>1))*24+x+((24-width)>>1)]=ink[j*w+i]?1:0;
  }
  const result=predict(box,digit);
  return result==="skip"?"":result;
}
