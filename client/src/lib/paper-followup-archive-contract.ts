export type PaperArchiveInfo={path:string;digest:string;archived:boolean};
export const ARCHIVE_MAX_BYTES=20*1024*1024;
const IMAGE_EXT:Readonly<Record<string,string>>={"image/jpeg":"jpg","image/png":"png","image/webp":"webp"};
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DIGEST=/^[0-9a-f]{64}$/;
export function paperArchivePath(schoolId:string,sheetId:string,digest:string):string{
 if(!UUID.test(schoolId)||!UUID.test(sheetId)||!DIGEST.test(digest))throw Error("archive_info");
 return schoolId+"/"+sheetId+"/"+digest;
}
export function validatePaperArchiveInfo(value:unknown,schoolId:string,sheetId:string):PaperArchiveInfo{
 if(!value||typeof value!=="object")throw Error("archive_info");
 const x=value as Partial<PaperArchiveInfo>;
 if(typeof x.digest!=="string"||typeof x.path!=="string"||typeof x.archived!=="boolean"||x.path!==paperArchivePath(schoolId,sheetId,x.digest))throw Error("archive_info");
 return {path:x.path,digest:x.digest,archived:x.archived};
}
export function archiveImageExtension(type:string):string|undefined{
 return Object.prototype.hasOwnProperty.call(IMAGE_EXT,type)?IMAGE_EXT[type]:undefined;
}
export function validateArchiveSource(info:PaperArchiveInfo,sourceDigest:string,image:Pick<Blob,"size"|"type">):void{
 if(info.digest!==sourceDigest)throw Error("archive_source_mismatch");
 if(!archiveImageExtension(image.type)||!Number.isInteger(image.size)||image.size<=0||image.size>ARCHIVE_MAX_BYTES)throw Error("archive_format");
}
