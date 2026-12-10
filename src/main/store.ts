import { migrateAccounts } from "../shared/accounts";
import { app } from "electron";
import fs from "node:fs/promises";
import path from "node:path";
import type { Draft, ImageAsset, Platform, PlatformDefaultsMap } from "../shared/types";

export interface StoredImage extends ImageAsset {
  originalPath: string;
  thumbnailPath: string;
}

export interface StoredDraft extends Draft {}

export interface StoreData {
  trash?: { images: (StoredImage & {deletedAt:string})[]; drafts: (StoredDraft & {deletedAt:string})[] };
  accounts?: import("../shared/types").PlatformAccount[];
  images: StoredImage[];
  drafts: StoredDraft[];
  settings: {
    closeToTray?: boolean;
    contentStyles?: import("../shared/types").ContentStyle[];
    contentSeries?: import("../shared/types").ContentSeries[];
    backendUrl?: string;
    backendTokenEncrypted?: string;
    backendSessionExpired?: boolean;
    backendUserId?: string;
    backendPendingTask?: { id: string };
    platformDefaults?: Partial<PlatformDefaultsMap>;
    // Legacy fields are retained in existing stores, but never read or sent.
    deepSeekKeyEncrypted?: string;
    model?: string;
    volcKeysEncrypted?: string;
    volcPendingTask?: { id: string; reqKey: string };
    showBrowser?: boolean;
    missedSchedulePolicy?: "ask" | "catch_up";
    browserChannel?: "msedge" | "chrome" | "chromium";
  };
}

let data: StoreData;
let storeFile = "";
let writeChain: Promise<void> = Promise.resolve();
let lastBackup = 0;

export function getAppPaths() {
  const base = app.getPath("userData");
  return {
    base,
    assets: path.join(base, "assets"),
    thumbnails: path.join(base, "thumbnails"),
    exports: path.join(base, "exports"),
    database: path.join(base, "reach-data.json")
  };
}

export async function initStore() {
  const paths = getAppPaths();
  await Promise.all([
    fs.mkdir(paths.assets, { recursive: true }),
    fs.mkdir(paths.thumbnails, { recursive: true }),
    fs.mkdir(paths.exports, { recursive: true })
  ]);
  storeFile = paths.database;
  const backupNames = await fs.readdir(path.join(paths.base, "backups")).catch((error:NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  lastBackup = backupNames.filter(name => /^\d+\.json$/.test(name))
    .map(name => Number(name.slice(0, -5))).filter(time => Number.isFinite(time) && time <= Date.now())
    .reduce((latest, time) => Math.max(latest, time), 0);
  try {
    const raw = await fs.readFile(storeFile, "utf8");
    data = JSON.parse(raw) as StoreData;
    if(!data||typeof data!=="object"||Array.isArray(data)||
      (data.images!==undefined&&(!Array.isArray(data.images)||data.images.some(i=>!i||typeof i.id!=="string")))||
      (data.drafts!==undefined&&(!Array.isArray(data.drafts)||data.drafts.some(d=>!d||typeof d.id!=="string")))||
      (data.accounts!==undefined&&!Array.isArray(data.accounts))||
      (data.settings!==undefined&&data.settings!==null&&(typeof data.settings!=="object"||Array.isArray(data.settings)))) {
      throw new Error("本地数据结构无效，请从备份恢复");
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    data = { images: [], drafts: [], settings: {} };
    await persistStore();
  }
  data.images ??= [];
  data.drafts ??= [];
  data.settings ??= {};
  if (migrateAccounts(data)) {
    await fs.copyFile(storeFile, `${storeFile}.before-multi-account.json`, (await import("node:fs")).constants.COPYFILE_EXCL).catch(error => { if (error.code !== "EEXIST") throw error; });
    await persistStore();
  }
  if ("zhipuKeyEncrypted" in data.settings) {
    delete data.settings.zhipuKeyEncrypted;
    await persistStore();
  }
}

export function getStore(): StoreData {
  if (!data) throw new Error("本地存储尚未初始化");
  return data;
}

export async function persistStore() {
  if (!storeFile || !data) return;
  const snapshot = JSON.stringify(data, null, 2);
  writeChain = writeChain.catch(() => {}).then(async () => {
    // Snapshot the previous committed state, at most once per hour. Never
    // replace the live file if its safety copy cannot be written.
    if (Date.now() - lastBackup > 3600000) {
      try {
        const previous = await fs.readFile(storeFile, "utf8");
        JSON.parse(previous);
        const directory = path.join(getAppPaths().base, "backups");
        await fs.mkdir(directory, {recursive:true});
        await fs.writeFile(path.join(directory, `${Date.now()}.json`), previous, {flag:"wx"});
        const names = (await fs.readdir(directory)).filter(n => /^\d+\.json$/.test(n)).sort().reverse();
        for (const name of names.slice(7)) await fs.unlink(path.join(directory, name));
      } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
      lastBackup = Date.now();
    }
    const temp = `${storeFile}.tmp`;
    await fs.writeFile(temp, snapshot, "utf8");
    await fs.rename(temp, storeFile);
  });
  await writeChain;
}

export function recycleDrafts(ids: Set<string>) {
  const store = getStore();
  store.trash ??= {images:[], drafts:[]};
  store.trash.drafts.push(...store.drafts.filter(d => ids.has(d.id)).map(d => ({...d, deletedAt:new Date().toISOString()})));
}

export function findImage(id: string) {
  return getStore().images.find((item) => item.id === id);
}

export function findDraft(id: string) {
  return getStore().drafts.find((item) => item.id === id);
}

export function updateDraftRecord(id: string, patch: Partial<StoredDraft>) {
  const draft = findDraft(id);
  if (!draft) throw new Error("未找到草稿");
  Object.assign(draft, patch, { updatedAt: new Date().toISOString() });
  return draft;
}

export function platformBatchSize(platform: Platform) {
  if (platform === "tiktok") return 35;
  if (platform === "instagram" || platform === "facebook") return 10;
  if (platform === "x" || platform === "bluesky") return 4;
  return 1;
}
