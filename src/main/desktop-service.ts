import { app, BrowserWindow, Menu, nativeImage, Tray, powerMonitor } from "electron";
import { getStore, persistStore } from "./store";
import type { DesktopSettings } from "../shared/types";
let tray:Tray|undefined;
export function getDesktopSettings():DesktopSettings {
  const loginSupported=app.isPackaged && ["win32","darwin"].includes(process.platform);
  return {closeToTray:getStore().settings.closeToTray!==false,openAtLogin:loginSupported&&app.getLoginItemSettings().openAtLogin,loginSupported};
}
export async function saveDesktopSettings(value:Pick<DesktopSettings,"closeToTray"|"openAtLogin">) {
  if(!value||typeof value.closeToTray!=="boolean"||typeof value.openAtLogin!=="boolean")throw new Error("无效的桌面设置");
  const current=getDesktopSettings();
  if(!current.loginSupported&&value.openAtLogin)throw new Error("开机启动仅适用于安装版");
  if(current.loginSupported)app.setLoginItemSettings({openAtLogin:value.openAtLogin});
  getStore().settings.closeToTray=value.closeToTray;await persistStore();return getDesktopSettings();
}
export function installDesktop(show:()=>void,checkSchedules:()=>void) {
  // A small in-memory BGRA icon works in both packaged and development builds.
  const pixels=Buffer.alloc(32*32*4);
  for(let y=0;y<32;y++)for(let x=0;x<32;x++) { const i=(y*32+x)*4;pixels[i]=232;pixels[i+1]=100;pixels[i+2]=121;pixels[i+3]=(x>3&&x<28&&y>3&&y<28)?255:0; }
  tray=new Tray(nativeImage.createFromBitmap(pixels,{width:32,height:32}));
  tray.setToolTip("Fanzy Reach Studio · 后台定时发布");
  tray.setContextMenu(Menu.buildFromTemplate([{label:"打开 Fanzy Reach Studio",click:show},{type:"separator"},{label:"退出（停止本地定时）",click:()=>app.quit()}]));
  tray.on("click",show);
  powerMonitor.on("resume",checkSchedules);
  powerMonitor.on("unlock-screen",checkSchedules);
}
export function shouldHideToTray() {return !!tray&&getDesktopSettings().closeToTray;}
export function showDesktopWindow(window:BrowserWindow|null) {if(window){if(window.isMinimized())window.restore();window.show();window.focus();}}
