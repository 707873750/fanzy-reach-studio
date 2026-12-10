import { dialog, ipcMain, type BrowserWindow } from 'electron';
import type { UnsavedChangesWarning } from '../shared/types';

export function installUnsavedChangesGuard(window: BrowserWindow, hiding = () => false) {
  let warning: UnsavedChangesWarning | null = null;
  let approved = false;
  const receive = (event: Electron.IpcMainEvent, value: unknown) => {
    if (event.sender !== window.webContents) return;
    if (value === null) { warning = null; approved = false; return; }
    if (!value || typeof value !== 'object') return;
    const data = value as UnsavedChangesWarning;
    if (![data.message, data.stay, data.discard].every(text => typeof text === 'string' && text.length > 0 && text.length <= 500)) return;
    warning = data;
    approved = false;
  };
  const confirm = (force = false) => {
    if (approved || (!warning && !force)) return true;
    const labels = warning || {message:'This draft has unsaved changes. Discard them and leave?', stay:'Keep editing', discard:'Discard and leave'};
    const discard = dialog.showMessageBoxSync(window, {type:'warning', title:'Fanzy Reach Studio', message:labels.message,
      buttons:[labels.stay, labels.discard], defaultId:0, cancelId:0, noLink:true}) === 1;
    if (discard) { warning = null; approved = true; }
    return discard;
  };
  ipcMain.on('drafts:unsaved-changes', receive);
  window.on('close', event => { if (!hiding() && !confirm()) event.preventDefault(); });
  window.webContents.on('will-prevent-unload', event => { if (confirm(true)) event.preventDefault(); });
  window.on('closed', () => ipcMain.removeListener('drafts:unsaved-changes', receive));
  return confirm;
}
