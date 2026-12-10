import fs from "node:fs/promises";
import { createReadStream } from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { z } from "zod";
import { getAppPaths, getStore, persistStore, type StoredImage } from "./store";
import type { BackupInfo, Draft } from "../shared/types";
import { isPublishRecord } from "../shared/draft-lifecycle";

const platforms = z.enum(["x","instagram","pinterest","tiktok","bluesky","facebook"]);
const maybeTime=z.string().nullable().optional();
const draftSchema = z.object({id:z.string(),seriesId:z.string().optional(),platform:platforms,accountId:z.string().optional(),imageIds:z.array(z.string()),title:z.string(),caption:z.string(),hashtags:z.array(z.string()),altText:z.string(),status:z.enum(["draft","ready","scheduled","local_scheduled","prepared","published","reminder_due","platform_scheduled"]),createdAt:z.string(),updatedAt:z.string(),
  mediaType:z.enum(["image","video"]).optional(),captionHtml:z.string().optional(),sharedCaptionHtml:z.string().optional(),independentCaptionHtml:z.string().optional(),copyGroupId:z.string().optional(),captionMode:z.enum(["shared","independent"]).optional(),sharedCaption:z.string().optional(),independentCaption:z.string().optional(),scheduledAt:maybeTime,publishedUrl:maybeTime,publishAt:maybeTime,xScheduledAt:maybeTime,boardName:z.string().optional(),tiktokPrivacy:z.enum(["public","self_only"]).optional(),scheduleMode:z.enum(["native","local"]).nullable().optional(),
  browserPublish:z.object({state:z.enum(["running","needs_attention","uncertain","succeeded","scheduled"]),message:z.string(),submittedAt:z.string().optional(),notAttempted:z.boolean().optional()}).optional()});
const imageSchema = z.object({id:z.string(),fileName:z.string(),mimeType:z.string(),width:z.number().nonnegative(),height:z.number().nonnegative(),size:z.number().nonnegative(),sha256:z.string(),createdAt:z.string(),originalPath:z.string(),thumbnailPath:z.string(),tags:z.array(z.string()).optional(),favorite:z.boolean().optional(),sourceFolders:z.array(z.string()).optional(),video:z.object({duration:z.number().nonnegative(),fps:z.number().nonnegative(),codec:z.string(),audioCodec:z.string().optional(),pixelFormat:z.string()}).optional()});
const seriesSchema = z.object({id:z.string(),name:z.string().min(1).max(60),paused:z.boolean(),slots:z.array(z.object({weekday:z.number().int().min(0).max(6),time:z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)})).min(1).max(28)});
const dataSchema = z.object({images:z.array(imageSchema),drafts:z.array(draftSchema),accounts:z.array(z.object({id:z.string(),platform:platforms,name:z.string(),deletedAt:z.string().optional()})).optional(),settings:z.object({contentSeries:z.array(seriesSchema).optional(),contentStyles:z.array(z.object({name:z.string(),language:z.string(),tone:z.string(),audience:z.string(),brand:z.string(),forbidden:z.string()})).optional()}).passthrough()});
const fileSchema = z.object({imageId:z.string(),original:z.string(),thumbnail:z.string(),hash:z.string().regex(/^[a-f0-9]{64}$/),thumbnailHash:z.string().regex(/^[a-f0-9]{64}$/)});
const manifestSchema = z.object({format:z.literal("fanzy-backup-v1"),createdAt:z.string(),data:dataSchema,files:z.array(fileSchema)});
async function hash(file:string) { const h=crypto.createHash("sha256"); for await(const chunk of createReadStream(file)) h.update(chunk); return h.digest("hex"); }
async function safeFile(root:string, relative:string) {
  const base=await fs.realpath(root), file=await fs.realpath(path.resolve(root,relative));
  const rel=path.relative(base,file);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel) || !(await fs.stat(file)).isFile()) throw new Error("备份文件路径无效");
  return file;
}
export async function listBackups():Promise<BackupInfo[]> {
  const directory=path.join(getAppPaths().base,"backups");
  const names=await fs.readdir(directory).catch((e:NodeJS.ErrnoException)=>{if(e.code==='ENOENT')return [];throw e;});
  const result:BackupInfo[]=[];
  for(const id of names.filter(n=>/^\d+\.json$/.test(n)).sort().reverse()) {
    try { const data=dataSchema.parse(JSON.parse(await fs.readFile(path.join(directory,id),"utf8"))); result.push({id,createdAt:new Date(Number(id.slice(0,-5))).toISOString(),images:data.images.length,drafts:data.drafts.length}); } catch { /* Invalid snapshots cannot be selected. */ }
  }
  return result;
}
export async function exportBackup(parent:string) {
  const store=getStore();
  // Only portable content: no tokens, browser profiles or machine paths.
  const data=JSON.parse(JSON.stringify({images:store.images,drafts:store.drafts,accounts:store.accounts?.filter(a=>!a.deletedAt),settings:{contentStyles:store.settings.contentStyles,contentSeries:store.settings.contentSeries}}));
  const directory=path.join(parent,`Fanzy-backup-${new Date().toISOString().replace(/[:.]/g,"-")}-${crypto.randomUUID().slice(0,8)}`);
  await fs.mkdir(directory,{recursive:false});
  const files:z.infer<typeof fileSchema>[]=[];
  for(const [i,asset] of (data.images as StoredImage[]).entries()) {
    const original=`${i}${path.extname(asset.originalPath)}`,thumbnail=`${i}.thumb.webp`;
    const originalSource=await safeFile(getAppPaths().assets,path.relative(getAppPaths().assets,asset.originalPath));
    const thumbSource=await safeFile(getAppPaths().thumbnails,path.relative(getAppPaths().thumbnails,asset.thumbnailPath));
    await fs.copyFile(originalSource,path.join(directory,original));
    await fs.copyFile(thumbSource,path.join(directory,thumbnail));
    files.push({imageId:asset.id,original,thumbnail,hash:await hash(path.join(directory,original)),thumbnailHash:await hash(path.join(directory,thumbnail))});
    asset.originalPath=original;asset.thumbnailPath=thumbnail;delete asset.sourceFolders;
  }
  for(const draft of data.drafts) draft.preparedFolder=null;
  // The manifest is the commit marker; interrupted exports are never restorable.
  await fs.writeFile(path.join(directory,"manifest.json"),JSON.stringify({format:"fanzy-backup-v1",createdAt:new Date().toISOString(),data,files},null,2),{flag:"wx"});
  return directory;
}
export async function inspectBackup(source:string,local=false) {
  if((await fs.stat(source)).size>64*1024*1024) throw new Error("备份索引过大");
  const raw=JSON.parse(await fs.readFile(source,"utf8"));
  const manifest=local?undefined:manifestSchema.parse(raw);
  const data=local?dataSchema.parse(raw):manifest!.data;
  if(new Set(data.images.map(i=>i.id)).size!==data.images.length || new Set(data.drafts.map(d=>d.id)).size!==data.drafts.length) throw new Error("备份包含重复编号");
  const accountMap=new Map((data.accounts||[]).map(account=>[account.id,account]));
  if(accountMap.size!==(data.accounts||[]).length)throw new Error("备份包含重复账号编号");
  for(const draft of data.drafts){const account=accountMap.get(draft.accountId||`default-${draft.platform}`);if(account&&account.platform!==draft.platform)throw new Error("备份账号与草稿平台不匹配");}
  const sources=new Map<string,{original:string;thumbnail:string;hash:string;thumbnailHash:string}>();
  for(const asset of data.images) {
    let original:string,thumbnail:string,originalHash:string,thumbnailHash:string;
    if(local) {
      original=await safeFile(getAppPaths().assets,path.relative(getAppPaths().assets,asset.originalPath));
      thumbnail=await safeFile(getAppPaths().thumbnails,path.relative(getAppPaths().thumbnails,asset.thumbnailPath));
      originalHash=await hash(original);thumbnailHash=await hash(thumbnail);
    } else {
      const entry=manifest!.files.filter(f=>f.imageId===asset.id);
      if(entry.length!==1) throw new Error("备份素材索引不完整");
      original=await safeFile(path.dirname(source),entry[0].original);thumbnail=await safeFile(path.dirname(source),entry[0].thumbnail);
      originalHash=entry[0].hash;thumbnailHash=entry[0].thumbnailHash;
      if(await hash(original)!==originalHash || await hash(thumbnail)!==thumbnailHash) throw new Error("备份素材校验失败");
    }
    if(!/^\.(jpe?g|png|webp|gif|avif|heic|heif|tiff?|mp4|mov|m4v|webm)$/i.test(path.extname(original)) || path.extname(thumbnail).toLowerCase()!==".webp") throw new Error("备份包含不支持的素材格式");
    sources.set(asset.id,{original,thumbnail,hash:originalHash,thumbnailHash});
  }
  return {data,sources};
}
export async function restoreBackup(backup:Awaited<ReturnType<typeof inspectBackup>>) {
  const store=getStore(), ids=new Map<string,string>(), accounts=new Map<string,string>();
  const images:StoredImage[]=[];
  const usedAccounts=new Set(backup.data.drafts.map(d=>d.accountId||`default-${d.platform}`));
  const newAccounts=(backup.data.accounts||[]).filter(a=>!a.deletedAt||usedAccounts.has(a.id)).map(a=>{const id=crypto.randomUUID();accounts.set(a.id,id);return {id,platform:a.platform,name:`${a.name || a.platform} · 恢复`};});
  const copied:string[]=[];
  try { for(const asset of backup.data.images) {
    const source=backup.sources.get(asset.id)!,id=crypto.randomUUID();ids.set(asset.id,id);
    const originalPath=path.join(getAppPaths().assets,id+path.extname(source.original)),thumbnailPath=path.join(getAppPaths().thumbnails,id+".webp");
    copied.push(originalPath);await fs.copyFile(source.original,originalPath);
    copied.push(thumbnailPath);await fs.copyFile(source.thumbnail,thumbnailPath);
    // Revalidate the actual copies after the confirmation dialog: a removable
    // disk or sync client may have changed the backup since inspection.
    if(await hash(originalPath)!==source.hash||await hash(thumbnailPath)!==source.thumbnailHash)throw new Error("备份素材在恢复期间发生变化，请重新校验");
    images.push({...asset,id,originalPath,thumbnailPath,sha256:source.hash} as StoredImage);
  } } catch(error) {await Promise.allSettled(copied.map(file=>fs.unlink(file)));throw error;}
  const seriesIds=new Map<string,string>();
  const restoredSeries=(backup.data.settings.contentSeries||[]).map(s=>{const id=crypto.randomUUID();seriesIds.set(s.id,id);return {...s,id,paused:true};});
  const groups=new Map<string,string>();
  const drafts=backup.data.drafts.map(raw=>{
    const d={...raw} as unknown as Draft;
    const oldAccount=d.accountId||`default-${d.platform}`;
    if(!accounts.has(oldAccount)){const id=crypto.randomUUID();accounts.set(oldAccount,id);newAccounts.push({id,name:`${d.platform} · 恢复`,platform:d.platform});}
    if(d.copyGroupId&&!groups.has(d.copyGroupId))groups.set(d.copyGroupId,crypto.randomUUID());
    const record=d.status==="published"||d.status==="platform_scheduled"||["uncertain","scheduled","succeeded"].includes(d.browserPublish?.state||"");
    return {...d,id:crypto.randomUUID(),seriesId:d.seriesId?seriesIds.get(d.seriesId):undefined,accountId:accounts.get(oldAccount),imageIds:d.imageIds.map(id=>ids.get(id)||`missing-${crypto.randomUUID()}`),copyGroupId:d.copyGroupId?groups.get(d.copyGroupId):undefined,preparedFolder:null,
      ...(!record?{status:"draft" as const,scheduledAt:null,publishAt:null,xScheduledAt:null,scheduleMode:null,browserPublish:undefined}:{})};
  });
  const previous={images:store.images,drafts:store.drafts,accounts:store.accounts,styles:store.settings.contentStyles,series:store.settings.contentSeries};
  store.images=[...images,...store.images];store.drafts=[...drafts,...store.drafts];store.accounts=[...(store.accounts||[]),...newAccounts];
  store.settings.contentSeries=[...(store.settings.contentSeries||[]),...restoredSeries];
  store.settings.contentStyles=[...(store.settings.contentStyles||[]),...(backup.data.settings.contentStyles||[])].slice(0,20);
  try { await persistStore(); } catch(error) {store.images=previous.images;store.drafts=previous.drafts;store.accounts=previous.accounts;store.settings.contentStyles=previous.styles;store.settings.contentSeries=previous.series;await Promise.allSettled(copied.map(file=>fs.unlink(file)));throw error;}
}
export async function recoverCorruptStore(id:string) {
  if(!/^\d+\.json$/.test(id))throw new Error("无效的备份编号");
  const source=path.join(getAppPaths().base,"backups",id);
  await inspectBackup(source,true);
  const raw=JSON.parse(await fs.readFile(source,"utf8"));
  // Old snapshots may predate a successful submission. Never resume execution
  // or offer a retry as if we knew no external side effect occurred.
  for(const draft of raw.drafts) {
    if(!isPublishRecord(draft)) {
      draft.status="prepared";
      draft.browserPublish={state:"uncertain",message:"从旧备份恢复，请先到平台核对是否已发布或已排程。"};
    }
  }
  const database=getAppPaths().database;
  await fs.copyFile(database,`${database}.damaged-${Date.now()}`);
  await fs.writeFile(`${database}.recovery`,JSON.stringify(raw,null,2));
  await fs.rename(`${database}.recovery`,database);
}
export function listTrash() {
  const trash=getStore().trash;
  return [...(trash?.images||[]).map(i=>({id:i.id,kind:"image" as const,name:i.fileName,deletedAt:i.deletedAt})),...(trash?.drafts||[]).map(d=>({id:d.id,kind:"draft" as const,name:d.title||d.caption.slice(0,60)||d.platform,deletedAt:d.deletedAt}))].sort((a,b)=>b.deletedAt.localeCompare(a.deletedAt));
}
export async function restoreTrash(id:string,kind:"image"|"draft") {
  const store=getStore(),trash=store.trash;if(!trash)throw new Error("回收站条目不存在");
  const previous={images:[...store.images],drafts:[...store.drafts],trashImages:[...trash.images],trashDrafts:[...trash.drafts]};
  let restoredAccount:NonNullable<typeof store.accounts>[number]|undefined;
  let accountDeletedAt:string|undefined;
  if(kind==="image") {
    const item=trash.images.find(i=>i.id===id);if(!item||store.images.some(i=>i.id===id))throw new Error("回收站条目不存在或编号冲突");
    await fs.access(item.originalPath);const {deletedAt,...image}=item;store.images.unshift(image);trash.images=trash.images.filter(i=>i.id!==id);
  } else if(kind==="draft") {
    const item=trash.drafts.find(d=>d.id===id);if(!item||store.drafts.some(d=>d.id===id))throw new Error("回收站条目不存在或编号冲突");
    const {deletedAt,...draft}=item;
    if(!["published","platform_scheduled"].includes(draft.status)&&!["uncertain","scheduled","succeeded"].includes(draft.browserPublish?.state||"")){Object.assign(draft,{status:"draft",publishAt:null,xScheduledAt:null,scheduledAt:null,scheduleMode:null,browserPublish:undefined});}
    restoredAccount=store.accounts?.find(a=>a.id===(draft.accountId||`default-${draft.platform}`));
    accountDeletedAt=restoredAccount?.deletedAt;
    if(restoredAccount)delete restoredAccount.deletedAt;
    store.drafts.unshift(draft);trash.drafts=trash.drafts.filter(d=>d.id!==id);
  } else throw new Error("无效的回收站类型");
  try {await persistStore();} catch(error) {store.images=previous.images;store.drafts=previous.drafts;trash.images=previous.trashImages;trash.drafts=previous.trashDrafts;if(restoredAccount)restoredAccount.deletedAt=accountDeletedAt;throw error;}
}
