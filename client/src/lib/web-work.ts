// Only internal destinations. Session parameters are validated again against
// the freshly fetched class list by attendance and memorization.
const routes = /^\/(?:dashboard|branches|subscription|students(?:\/(?:import|smart-registration|registration-form|new|[\da-f-]{36}(?:\/edit)?))?|classes(?:\/(?:new|[\da-f-]{36}))?|teachers(?:\/(?:new|[\da-f-]{36}(?:\/edit)?))?|registrations|documents|guardians(?:\/import)?|notifications|receipts|finance(?:\/(?:fee-plans|charges|payments|treasury(?:\/reconciliation)?|expenses|period-close|statements|reports))?|staff(?:\/(?:attendance|schedules|payroll(?:\/history)?))?|academic-substitutions|paper-followup|excellence|attendance(?:\/session)?|school-track|academic-reports|memorization(?:\/(?:hifz|recitation|revision|assessment|student-card|group))?|members|backups|parent(?:\/(?:notifications|excellence-certificates|students\/[\da-f-]{36}))?|platform-owner|school-registration)$/;
export function safePage(path: string, query = "") {
  if (!routes.test(path)) return "";
  const allowed = new URLSearchParams();
  for(const [k,v] of new URLSearchParams(query)) {
    if (["tab","mode","section","view","branchId","classId","studentId","date","session","page","period","month","year"].includes(k) &&
        /^[a-zA-Z0-9_-]{1,64}$/.test(v)) allowed.set(k,v);
  }
  return path + (allowed.size ? "?" + allowed.toString() : "");
}

export function pageForPortal(last: string, portal: string): string {
  const [path,search] = last.split("?");
  if (!path || safePage(path,search)!==last) return portal;
  if(portal==="/parent") return path.startsWith("/parent") ? last : portal;
  if(path.startsWith("/parent") || path==="/platform-owner" || path==="/school-registration") return portal;
  if(portal==="/dashboard") return last;
  if(portal==="/branches" && /^\/(branches|students|teachers|classes|attendance|memorization|finance|staff|receipts|notifications|academic-reports|school-track|members|registrations|documents)(\/|$)/.test(path)) return last;
  if(portal==="/finance" && /^\/(finance|staff|receipts|notifications)(\/|$)/.test(path)) return last;
  if(portal==="/members" && /^\/(members|registrations|students|guardians|documents|notifications)(\/|$)/.test(path)) return last;
  if((portal==="/attendance" || portal==="/memorization") &&
      /^\/(attendance|memorization|academic-reports|academic-substitutions|school-track|notifications|excellence)(\/|$)/.test(path)) return last;
  return portal;
}

export const lifetime = 7*24*60*60*1000;
type Page = { touched:number; fields:Record<string,unknown> };
type Snapshot = { pages:Record<string,Page> };
const encoder = new TextEncoder();
export async function importKey(material:string){
  if(!/^[0-9a-f]{64}$/.test(material))throw Error("invalid_key");
  return crypto.subtle.importKey("raw", Uint8Array.from(material.match(/../g)!,v=>parseInt(v,16)), "AES-GCM",false,["encrypt","decrypt"]);
}
async function seal(key:CryptoKey,context:string,plain:ArrayBuffer) {
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const bytes=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:encoder.encode(context)},key,plain);
  const all=new Uint8Array(12+bytes.byteLength);
  all.set(iv);all.set(new Uint8Array(bytes),12);
  return all;
}
function open(key:CryptoKey,context:string,all:Uint8Array<ArrayBuffer>){
  return crypto.subtle.decrypt({name:"AES-GCM",iv:all.slice(0,12),additionalData:encoder.encode(context)},key,all.subarray(12));
}
function encode(bytes: Uint8Array) {
  let value="";
  for(let i=0;i<bytes.length;i+=8192)value+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(value);
}

export async function openWork(scope:string,key:CryptoKey,storage:Storage,onError:()=>void) {
  const store="qos:work:v1:"+scope;
  const stored=storage.getItem(store);
  let snapshot:Snapshot={pages:{}};
  if(stored){
    try{
      const bytes=await open(key,store,Uint8Array.from(atob(stored),c=>c.charCodeAt(0)));
      snapshot=JSON.parse(new TextDecoder().decode(bytes));
    }catch{onError();}
  }
  const valid=(page?:Page)=>page && page.touched<=Date.now()+60000 && Date.now()-page.touched<lifetime;
  for(const [p,v] of Object.entries(snapshot.pages))if(!valid(v))delete snapshot.pages[p];
  let revision=0;
  let scheduled=false;
  // Coalesce changes in one React commit and discard slower, older encryptions.
  function save(){
    revision++;
    if(scheduled)return;
    scheduled=true;
    queueMicrotask(async()=>{
      scheduled=false;
      const at=revision;
      try{
        const serialized=JSON.stringify(snapshot);
        const bytes=await seal(key,store,encoder.encode(serialized).buffer);
        if(revision===at)storage.setItem(store,encode(bytes));
      }catch{onError();}
    });
  }
  function read<T>(page:string,field:string):T|undefined {
    const entry=snapshot.pages[page];
    return valid(entry)?entry.fields[field] as T:undefined;
  }
  function write(page:string,field:string,value:unknown){
    if(!page || read(page,field)===value)return;
    if(!valid(snapshot.pages[page]))snapshot.pages[page]={touched:Date.now(),fields:{}};
    const entry=snapshot.pages[page];
    entry.touched=Date.now();
    if(value===undefined)delete entry.fields[field];else entry.fields[field]=value;
    save();
  }
  function clear(page:string){
    delete snapshot.pages[page];save();
  }
  let files=Promise.resolve();
  return {read,write,clear,
    resume(portal:string){
      const next=pageForPortal(read<string>("@","last")??"",portal);
      write("@","portal",portal);
      // Consume before navigation. A denied destination must never loop.
      write("@","last",undefined);
      return next;
    },
    async file(slot:string,source?:File|null):Promise<File|null>{
      const execute=async()=>{
      const id=store+":"+slot;
      const db=await new Promise<IDBDatabase>((resolve,reject)=>{
        const request=indexedDB.open("qos-encrypted-work",1);
        request.onupgradeneeded=()=>request.result.createObjectStore("files");
        request.onsuccess=()=>resolve(request.result);
        request.onerror=()=>reject(request.error);
      });
      try{
        if(source!==undefined){
          const bytes=source?await seal(key,id,await source.arrayBuffer()):null;
          const tx=db.transaction("files","readwrite");
          const files=tx.objectStore("files");
          if(source)files.put({bytes,type:source.type,touched:Date.now()},id);
          else files.delete(id);
          await new Promise<void>((resolve,reject)=>{
            tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error);
          });
          return null;
        }
        const req=db.transaction("files").objectStore("files").get(id);
        const record=await new Promise<any>((resolve,reject)=>{
          req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
        });
        if(!record)return null;
        if(!valid(record)){db.transaction("files","readwrite").objectStore("files").delete(id);return null;}
        const plain=await open(key,id,record.bytes);
        return new File([plain],record.type==="application/pdf"?"scan.pdf":"scan",{type:record.type});
      } finally {db.close();}
      };
      const task=files.then(execute);
      files=task.then(()=>{},()=>{});
      return task;
    }
  };
}
export type WebWork=Awaited<ReturnType<typeof openWork>>;
