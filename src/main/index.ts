import { previewImageEdit, saveImageEdit, previewPublishImage } from "./image-editor";
import { listAccounts, addAccount, renameAccount, deleteAccount } from "./accounts";
import { canEditCopy } from "../shared/draft-copy";
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, Notification, shell, protocol, net } from "electron";
import { pathToFileURL } from "node:url";
import { getDesktopSettings, saveDesktopSettings, installDesktop, shouldHideToTray, showDesktopWindow } from "./desktop-service";
import * as backups from "./backup-service";
import * as reports from "./report-service";
import * as series from "./series-service";
import { checkAccount, isBrowserBusy } from "./browser-publisher";
import path from "node:path";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import { initStore, getStore, persistStore, getAppPaths, findDraft, findImage } from "./store";
import { importFiles, listImages, deleteImage } from "./image-service";
import { saveVolcKeys, clearVolcKeys, loadEditImage } from "./image-generation";
import { backendLogin, backendRegister, backendLogout, backendAccount, backendCheckin, generateImage, resumeImageTask, discardImageTask, getGeneratedImage, saveGeneratedImage } from "./backend-service";
import { createDrafts, listDrafts, deleteDraft, deleteDrafts, deleteLocalScheduledDrafts, deletePublishRecords, updateDraft, prepareDraft, markPublished, scheduleDraft } from "./draft-service";
import { getSettings } from "./settings-service";
import { previewCaption, generateCaption, generateSharedCaption } from "./ai-service";
import type { CopyOptions, Platform } from "../shared/types";
import { runDueScheduledDrafts, assertNotPublishing, getBrowserSettings, saveBrowserSettings, closePlatformBrowser, openPlatformBrowser, publishDrafts, cancelPublishBatch, getPublishBatch, resolvePublish, recoverPublishing, stopPublisher } from "./browser-publisher";

import { initLogs, log, getLogs, flushLogs, errorDetail } from "./run-logger";
import { getPlatformDefaults, savePlatformDefaults } from "./platform-settings";
import { startPerformanceMonitor } from "./performance-monitor";
import { installUnsavedChangesGuard } from "./unsaved-changes";
import { getAppIcon } from "./app-icon";
let stopPerformanceMonitor: (()=>void) | undefined;
let confirmDiscardOnExit: (()=>boolean) | undefined;

const primaryInstance = app.requestSingleInstanceLock();
if (!primaryInstance) app.quit();
app.on("second-instance", () => showDesktopWindow(mainWindow));
protocol.registerSchemesAsPrivileged([{scheme:"fanzy-media",privileges:{standard:true,secure:true,supportFetchAPI:true}}]);
let maintenance = false;
let activeOperations = 0;

let mainWindow: BrowserWindow | null = null;
let reminderTimer: NodeJS.Timeout | null = null;

async function walkImages(folder: string, depth = 0): Promise<string[]> {
  if (depth > 2) return [];
  const entries = await fs.readdir(folder, { withFileTypes: true });
  const results: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(folder, entry.name);
    if (entry.isDirectory()) {
      results.push(...await walkImages(fullPath, depth + 1));
    } else if (entry.isFile() && /\.(jpe?g|png|webp|gif|mp4|mov|m4v|webm)$/i.test(entry.name)) {
      results.push(fullPath);
    }
    if (results.length >= 500) break;
  }
  return results.slice(0, 500);
}

function registerIpc() {
  const handle = (channel: string, listener: (event: Electron.IpcMainInvokeEvent, ...args: any[]) => any) => {
    ipcMain.handle(channel, async (event, ...args) => {
      const exclusive=["backup:export","backup:restore","trash:restore"].includes(channel);
      if(maintenance || (exclusive && (activeOperations>0 || isBrowserBusy()))) throw new Error("请等待当前操作完成后再备份或恢复");
      if(exclusive)maintenance=true;
      activeOperations++;
      const quiet = ["logs:list", "logs:renderer-error", "browser:settings", "images:list", "drafts:list", "settings:get", "clipboard:copy"].includes(channel);
      if (!quiet) void log({ source: "app", level: "info", step: channel, message: "开始操作：" + channel });
      try {
        const result = await listener(event, ...args);
        if (!quiet) void log({ source: "app", level: "info", step: `${channel}.done`, message: "操作完成：" + channel });
        return result;
      }
      catch (error) {
        if (channel !== "logs:list") void log({ source: "app", level: "error", step: channel, message: "操作失败：" + channel, detail: errorDetail(error) });
        throw error;
      }
      finally {activeOperations--;if(exclusive)maintenance=false;}
    });
  };
  handle("logs:list", () => getLogs());
  handle("desktop:get",()=>getDesktopSettings());
  handle("desktop:save",(_e,value)=>saveDesktopSettings(value));
  handle("accounts:check",(_e,id)=>checkAccount(id));
  handle("backup:list",()=>backups.listBackups());
  handle("backup:export",async()=>{
    const result=await dialog.showOpenDialog({title:"选择完整备份的保存文件夹",properties:["openDirectory","createDirectory"]});
    return result.canceled?null:backups.exportBackup(result.filePaths[0]);
  });
  handle("backup:restore",async(_e,id?:string)=>{
    let source:string;
    if(id!==undefined){if(typeof id!=="string"||!/^\d+\.json$/.test(id))throw new Error("无效的备份编号");source=path.join(getAppPaths().base,"backups",id);}
    else {const result=await dialog.showOpenDialog({title:"选择完整备份的 manifest.json",properties:["openFile"],filters:[{name:"备份索引",extensions:["json"]}]});if(result.canceled)return false;source=result.filePaths[0];}
    const backup=await backups.inspectBackup(source,id!==undefined);
    const confirmation=await dialog.showMessageBox({type:"question",message:`校验通过：${backup.data.images.length} 项素材、${backup.data.drafts.length} 条草稿。恢复为副本？`,detail:"保留当前数据。恢复的账号需重新登录，未完成任务恢复为草稿，不会自动发布。",buttons:["取消","恢复副本"],defaultId:0,cancelId:0});
    if(confirmation.response!==1)return false;
    await backups.restoreBackup(backup);return true;
  });
  handle("trash:list",()=>backups.listTrash());
  handle("trash:restore",(_e,id,kind)=>backups.restoreTrash(id,kind));
  handle("report:export",async()=>{
    const result=await dialog.showSaveDialog({defaultPath:"Fanzy-publishing-report.csv",filters:[{name:"CSV",extensions:["csv"]}]});
    if(result.canceled||!result.filePath)return false;await fs.writeFile(result.filePath,reports.exportReport(),"utf8");return true;
  });
  handle("logs:renderer-error", (_event, message, detail) => log({ source: "app", level: "error", step: "renderer.error", message: String(message).slice(0, 2000), detail: typeof detail === "string" ? detail.slice(0, 6000) : undefined }));
  handle("logs:folder", async () => {
    const snapshot = await getLogs();
    const error = await shell.openPath(snapshot.directory);
    if (error) throw new Error(error);
  });
  handle("images:edit-preview", (_event, id, options) => previewImageEdit(id, options));
  handle("images:edit-save", (_event, id, options) => saveImageEdit(id, options));
  handle("images:publish-preview", (_event, id, platform) => previewPublishImage(id, platform));
  handle("accounts:list", () => listAccounts());
  handle("accounts:add", (_event, platform, name) => addAccount(platform, name));
  handle("accounts:delete", (_event, id: string) => deleteAccount(id));
  handle("accounts:rename", (_event, id, name) => renameAccount(id, name));
  handle("browser:settings", () => getBrowserSettings());
  handle("browser:settings-save", (_event, settings) => saveBrowserSettings(settings));
  handle("browser:close", (_event, platform: Platform, accountId?: string) => closePlatformBrowser(platform, accountId));
  handle("browser:open", (_event, platform: Platform, viewOnly: unknown, accountId?: string) => openPlatformBrowser(platform, viewOnly === true, accountId));
  handle("browser:publish", (_event, ids: string[]) => publishDrafts(ids));
  handle("browser:cancel-publish", () => cancelPublishBatch());
  handle("browser:publish-batch", () => getPublishBatch());
  handle("browser:resolve", (_event, id: string, published: boolean) => resolvePublish(id, published));
  handle("images:import-files", async () => {
    const result = await dialog.showOpenDialog({
      title: "选择图片",
      properties: ["openFile", "multiSelections"],
      filters: [{ name: "图片和视频", extensions: ["jpg", "jpeg", "png", "webp", "gif", "mp4", "mov", "m4v", "webm"] }]
    });
    if (result.canceled) return { imported: [], duplicates: [], errors: [] };
    return importFiles(result.filePaths);
  });

  handle("images:import-folder", async () => {
    const result = await dialog.showOpenDialog({
      title: "选择图片文件夹",
      properties: ["openDirectory"]
    });
    if (result.canceled || !result.filePaths[0]) {
      return { imported: [], duplicates: [], errors: [] };
    }
    const files = await walkImages(result.filePaths[0]);
    return importFiles(files, result.filePaths[0]);
  });

  handle("images:list", () => listImages());
  handle("images:delete", (_event, imageId: string) => deleteImage(imageId));
  handle("images:preview", async (_event, id: string) => {
    const asset = findImage(id);
    if (!asset) throw new Error("素材已不存在");
    const error = await shell.openPath(asset.originalPath);
    if (error) throw new Error(error);
  });

  handle("drafts:create", (_event, imageIds: string[], platforms: Platform[], copy?: CopyOptions, accountIds?: string[]) => {
    const allowed = ["instagram", "x", "pinterest", "tiktok", "bluesky", "facebook"];
    if (!Array.isArray(imageIds) || !Array.isArray(platforms) || platforms.some((p) => !allowed.includes(p))) {
      throw new Error("无效的草稿请求");
    }
    return createDrafts(imageIds, platforms, copy, accountIds);
  });
  handle("drafts:list", () => listDrafts());
  handle("history:delete", (_event, ids: string[]) => {
    if (!Array.isArray(ids) || ids.some(id => typeof id !== "string")) throw new Error("无效的发布记录请求");
    ids.forEach(id => assertNotPublishing(id));
    return deletePublishRecords(ids);
  });
  handle("drafts:delete", (_event, id: string) => { assertNotPublishing(id); return deleteDraft(id); });
  handle("drafts:delete-local-scheduled", (_event, ids: string[]) => {
    if (!Array.isArray(ids) || ids.some(id => typeof id !== "string")) throw new Error("无效的草稿请求");
    ids.forEach(id => assertNotPublishing(id));
    return deleteLocalScheduledDrafts(ids);
  });
  handle("drafts:delete-many", (_event, ids: string[]) => {
    if (!Array.isArray(ids) || ids.some(id => typeof id !== "string")) throw new Error("无效的草稿请求");
    ids.forEach(id => assertNotPublishing(id));
    return deleteDrafts(ids);
  });
  handle("drafts:update", (_event, id: string, patch) => {
    assertNotPublishing(id);
    const group = findDraft(id)?.copyGroupId;
    if (group) getStore().drafts.filter(d => d.copyGroupId === group).forEach(d => assertNotPublishing(d.id));
    return updateDraft(id, patch);
  });
  handle("content:styles", () => getStore().settings.contentStyles || []);
  handle("series:list", () => series.listContentSeries());
  handle("series:save", (_event, input) => series.saveContentSeries(input));
  handle("series:pause", (_event, id, paused) => series.pauseContentSeries(id, paused));
  handle("series:preview", (_event, input) => series.previewSeriesPlan(input));
  handle("series:apply", (_event, input, preview, activate) => series.applySeriesPlan(input, preview, activate));
  handle("content:save-styles", async (_event, styles) => {
    if (!Array.isArray(styles) || styles.length > 20 || styles.some(s => !s || ["name","language","tone","audience","brand","forbidden"].some(k => typeof s[k] !== "string" || s[k].length > 1000))) throw new Error("风格字段无效");
    getStore().settings.contentStyles = styles.map(s => ({name:s.name,language:s.language,tone:s.tone,audience:s.audience,brand:s.brand,forbidden:s.forbidden})); await persistStore();
  });
  handle("content:assets", async (_event, ids, tags, favorite) => {
    if (!Array.isArray(ids) || ids.length > 500 || ids.some(id => typeof id !== "string" || !findImage(id)) || !Array.isArray(tags) || tags.length > 30 || tags.some(t => typeof t !== "string" || t.length > 60) || typeof favorite !== "boolean") throw new Error("素材标签无效");
    for (const id of ids) Object.assign(findImage(id)!, {tags:[...new Set(tags)],favorite}); await persistStore();
  });
  handle("content:plan", async (_event, ids, start, minutes) => {
    if (!Array.isArray(ids) || !ids.length || ids.length > 100 || new Set(ids).size !== ids.length || typeof start !== "string" || !Number.isFinite(Date.parse(start)) || Date.parse(start) < Date.now()+300000 || !Number.isInteger(minutes) || minutes < 1 || minutes > 10080) throw new Error("请选择草稿、至少5分钟后的时间及有效间隔");
    for (const id of ids) { assertNotPublishing(id); const d = findDraft(id); if (!d || !canEditCopy(d) || d.status === "local_scheduled") throw new Error("只能安排未提交草稿"); }
    ids.forEach((id, i) => { const d = findDraft(id)!; d.publishAt = new Date(Date.parse(start)+i*minutes*60000).toISOString(); d.xScheduledAt = d.platform === "x" ? d.publishAt : null; d.updatedAt = new Date().toISOString(); }); await persistStore();
  });
  handle("drafts:preview-caption", (_event, id, input) => previewCaption(id, input));
  handle("drafts:generate", (_event, id: string) => { assertNotPublishing(id); return generateCaption(id); });
  handle("drafts:generate-shared", (_event, ids: string[]) => generateSharedCaption(ids));
  handle("drafts:prepare", (_event, id: string) => { assertNotPublishing(id); return prepareDraft(id); });

  // Native file drag: the user initiates the drag from the app and drops files
  // into the platform composer. This does not automate the destination website.
  ipcMain.on("files:start-drag", (event, draftId: string) => {
    if (typeof draftId !== "string" || draftId.length > 80) return;
    if (!mainWindow || event.sender !== mainWindow.webContents) return;
    const draft = findDraft(draftId);
    if (!draft || !draft.preparedFolder) return;

    const exportRoot = path.resolve(getAppPaths().exports);
    const preparedFolder = path.resolve(draft.preparedFolder);
    const relative = path.relative(exportRoot, preparedFolder);
    if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) return;
    if (!fsSync.existsSync(preparedFolder)) return;

    const maxFiles = draft.platform === "tiktok" ? 35 : (draft.platform === "instagram" || draft.platform === "facebook") ? 10 : (draft.platform === "x" || draft.platform === "bluesky") ? 4 : 1;
    const files = fsSync.readdirSync(preparedFolder, { withFileTypes: true })
      .filter((entry) => entry.isFile() && /\.(jpe?g|png|webp|mp4)$/i.test(entry.name))
      .slice(0, maxFiles)
      .map((entry) => path.join(preparedFolder, entry.name));
    if (!files.length || files.some((file) => !fsSync.existsSync(file))) return;

    const icon = nativeImage.createFromPath(findImage(draft.imageIds[0])?.thumbnailPath || files[0]);
    if (icon.isEmpty()) return;
    event.sender.startDrag({ file: files[0], files, icon });
  });
  handle("drafts:published", (_event, id: string, url?: string) => { assertNotPublishing(id); return markPublished(id, url); });
  handle("drafts:schedule", (_event, id: string, date: string) => { assertNotPublishing(id); return scheduleDraft(id, date); });

  handle("settings:get", () => getSettings());
  handle('backend:login', (_event, username, password) => backendLogin(username, password));
  handle('backend:register', (_event, username, password) => backendRegister(username, password));
  handle('backend:logout', () => backendLogout());
  handle('backend:account', () => backendAccount());
  handle('backend:checkin', () => backendCheckin());
  handle("settings:volc-save", (_event, ak, sk) => saveVolcKeys(ak, sk));
  handle("settings:volc-clear", () => clearVolcKeys());
  handle("images:generate", (_event, input) => generateImage(input));
  handle("images:generated", () => getGeneratedImage());
  handle("images:pick-edit", async () => {
    const result = await dialog.showOpenDialog({ title: "上传编辑底图", properties: ["openFile"], filters: [{ name: "图片", extensions: ["jpg", "jpeg", "png", "webp", "avif", "heic", "heif", "gif", "tif", "tiff"] }] });
    if (result.canceled || !result.filePaths[0]) return null;
    return loadEditImage(result.filePaths[0]);
  });
  handle("images:save-generated", (_event, taskId) => saveGeneratedImage(taskId));
  handle("images:resume", () => resumeImageTask());
  handle("images:discard", () => discardImageTask());
  handle("settings:platforms", () => getPlatformDefaults());
  handle("settings:platform-save", (_event, platform, value) => savePlatformDefaults(platform, value));

  handle("external:open", async (_event, url: string) => {
    const parsed = new URL(url);
    const allowedHosts = new Set([
      "bsky.app",
      "www.facebook.com",
      "facebook.com",
      "www.instagram.com",
      "instagram.com",
      "x.com",
      "www.pinterest.com",
      "pinterest.com",
      "www.tiktok.com",
      "tiktok.com",
      "platform.deepseek.com"
    ]);
    if (parsed.protocol !== "https:" || !allowedHosts.has(parsed.hostname)) {
      throw new Error("不支持打开此外部地址。");
    }
    await shell.openExternal(url);
  });
  handle("clipboard:copy", (_event, text: string) => {
    clipboard.writeText(String(text || "").slice(0, 10000));
    return true;
  });
}

function checkScheduledDrafts() {
  if(maintenance)return;
  void runDueScheduledDrafts();
  const now = Date.now();
  const due = getStore().drafts.filter((draft) =>
    draft.status === "scheduled" &&
    draft.scheduledAt &&
    new Date(draft.scheduledAt).getTime() <= now
  );
  if (!due.length) return;
  for (const draft of due) {
    draft.status = "reminder_due";
    draft.updatedAt = new Date().toISOString();
    if (Notification.isSupported()) {
      const notification = new Notification({
        title: "Fanzy Reach Studio",
        icon: getAppIcon(),
        body: `${draft.platform} 草稿已到提醒时间，请手动提交。`
      });
      notification.on("click", () => mainWindow?.show());
      notification.show();
    }
    mainWindow?.webContents.send("schedule:reminder", draft);
  }
  void persistStore();
}

function createWindow() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {label:"文件", submenu:[{label:"退出", role:"quit"}]},
    {label:"编辑", submenu:[{label:"撤销",role:"undo"},{label:"重做",role:"redo"},{type:"separator"},{label:"剪切",role:"cut"},{label:"复制",role:"copy"},{label:"粘贴",role:"paste"},{label:"全选",role:"selectAll"}]},
    {label:"视图", submenu:[{label:"重新加载",role:"reload"},{label:"开发者工具",role:"toggleDevTools"},{type:"separator"},{label:"实际大小",role:"resetZoom"},{label:"放大",role:"zoomIn"},{label:"缩小",role:"zoomOut"},{label:"全屏",role:"togglefullscreen"}]},
    {label:"窗口", submenu:[{label:"最小化",role:"minimize"},{label:"关闭",role:"close"}]}
  ]));
  mainWindow = new BrowserWindow({
    icon: getAppIcon(),
    autoHideMenuBar: true,
    width: 1440,
    height: 920,
    minWidth: 1080,
    minHeight: 700,
    backgroundColor: "#101116",
    title: "Fanzy Reach 发布工作室",
    webPreferences: {
      preload: path.join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true
    }
  });

  mainWindow.on("close",event=>{if(!closing&&shouldHideToTray()){event.preventDefault();mainWindow?.hide();}});
  confirmDiscardOnExit = installUnsavedChangesGuard(mainWindow,()=>!closing&&shouldHideToTray());
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) void shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.webContents.on("render-process-gone", (_event, details) => {
    void log({ source: "app", level: "error", step: "renderer.exited", message: `界面进程退出：${details.reason}，退出码 ${details.exitCode}` });
  });
  mainWindow.on("unresponsive",()=>{void log({source:"app",level:"warn",step:"performance.unresponsive",message:"程序窗口无响应"});});
  mainWindow.on("responsive",()=>{void log({source:"app",level:"info",step:"performance.responsive",message:"程序窗口恢复响应"});});

  if (process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void mainWindow.loadFile(path.join(__dirname, "../renderer/index.html"));
  }

  mainWindow.on("closed", () => {
    mainWindow = null;
    confirmDiscardOnExit = undefined;
  });
}

app.whenReady().then(async () => {
  if (!primaryInstance) return;
  if (process.platform === "darwin") app.dock?.setIcon(getAppIcon());
  await initLogs();
  try {await initStore();} catch(error) {
    const available=await backups.listBackups();
    const result=await dialog.showMessageBox({type:"error",message:"本地数据无法读取",detail:"可以从索引备份恢复。原文件会保留，恢复后的未完成任务需要先核对平台结果。\n"+String(error),buttons:["退出",...available.map(b=>b.createdAt)],defaultId:0,cancelId:0});
    if(!result.response){app.exit(1);return;}
    await backups.recoverCorruptStore(available[result.response-1].id);await initStore();
  }
  protocol.handle("fanzy-media",async request=>{
    const url=new URL(request.url);
    if(url.hostname!=="thumbnail")return new Response(null,{status:404});
    const asset=findImage(decodeURIComponent(url.pathname.slice(1)));
    if(!asset)return new Response(null,{status:404});
    const root=await fs.realpath(getAppPaths().thumbnails);
    try {
      const file=await fs.realpath(asset.thumbnailPath),relative=path.relative(root,file);
      if(!relative||relative.startsWith("..")||path.isAbsolute(relative))return new Response(null,{status:403});
      const response=await net.fetch(pathToFileURL(file).href);
      return new Response(response.body,{status:response.status,headers:{"Content-Type":"image/webp","Cache-Control":"private, max-age=86400"}});
    } catch {return new Response(null,{status:404});}
  });
  await recoverPublishing();
  registerIpc();
  stopPerformanceMonitor = startPerformanceMonitor();
  createWindow();
  installDesktop(()=>{if(!mainWindow)createWindow();showDesktopWindow(mainWindow);},checkScheduledDrafts);
  checkScheduledDrafts();
  reminderTimer = setInterval(checkScheduledDrafts, 30_000);

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
    showDesktopWindow(mainWindow);
  });
}).catch(error=>{dialog.showErrorBox("Fanzy Reach Studio 启动失败",String(error));app.exit(1);});

let closing = false;
app.on("before-quit", event => {
  if (closing) return;
  if (confirmDiscardOnExit && !confirmDiscardOnExit()) { event.preventDefault(); return; }
  event.preventDefault();
  closing = true;
  stopPerformanceMonitor?.();
  if (reminderTimer) clearInterval(reminderTimer);
  void stopPublisher().then(() => log({ source: "app", level: "info", step: "app.stop", message: "程序退出，正在保存日志" })).then(flushLogs).finally(() => app.quit());
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

