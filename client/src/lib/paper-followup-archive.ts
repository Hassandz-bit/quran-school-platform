import { getSupabaseClient } from "./supabase";
import { validatePaperArchiveInfo,validateArchiveSource,archiveImageExtension,type PaperArchiveInfo } from "./paper-followup-archive-contract";

const BUCKET="paper-followup-archive";
export async function getPaperArchive(schoolId:string,sheetId:string):Promise<PaperArchiveInfo>{
 const {data,error}=await getSupabaseClient().rpc("get_paper_followup_archive",{target_school_id:schoolId,target_sheet_id:sheetId});
 if(error||!data)throw error??Error("archive_info");
 return validatePaperArchiveInfo(data,schoolId,sheetId);
}
export async function savePaperArchive(schoolId:string,sheetId:string,sourceDigest:string,image:Blob):Promise<void>{
 const info=await getPaperArchive(schoolId,sheetId);
 validateArchiveSource(info,sourceDigest,image);
 if(info.archived)return;
 const {error}=await getSupabaseClient().storage.from(BUCKET).upload(info.path,image,{contentType:image.type,upsert:false,cacheControl:"0"});
 if(error){const latest=await getPaperArchive(schoolId,sheetId);if(!latest.archived||latest.digest!==sourceDigest)throw error;}
}
export async function downloadPaperArchive(schoolId:string,sheetId:string):Promise<boolean>{
 const info=await getPaperArchive(schoolId,sheetId);
 if(!info.archived)return false;
 const {data,error}=await getSupabaseClient().storage.from(BUCKET).download(info.path);
 if(error||!data)throw error??Error("archive_download");
 const extension=archiveImageExtension(data.type);
 if(!extension)throw Error("archive_format");
 const url=URL.createObjectURL(data);
 const anchor=document.createElement("a");
 anchor.href=url;anchor.download="QuranOS-"+sheetId+"."+extension;
 document.body.appendChild(anchor);anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
 return true;
}
