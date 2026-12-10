import { useEffect, useState } from "react";
import type { BackupInfo, DesktopSettings as Settings } from "../../shared/types";
import { t, formatDate, translateMessage } from "./i18n";
export default function DesktopSettings({disabled,refresh}:{disabled:boolean;refresh:()=>Promise<void>}) {
  const [settings,setSettings]=useState<Settings>(),[backups,setBackups]=useState<BackupInfo[]>([]),[trash,setTrash]=useState<Awaited<ReturnType<typeof window.reach.listTrash>>>([]);
  const [busy,setBusy]=useState(false),[message,setMessage]=useState("");
  const load=async()=>{const [s,b,tr]=await Promise.all([window.reach.getDesktopSettings(),window.reach.listBackups(),window.reach.listTrash()]);setSettings(s);setBackups(b);setTrash(tr);};
  useEffect(()=>{if(typeof window.reach.getDesktopSettings==="function")void load().catch(e=>setMessage(String(e)));},[]);
  const run=async(action:()=>Promise<string>)=>{setBusy(true);setMessage("");try{setMessage(await action());await load();await refresh();}catch(e){setMessage(String(e));}finally{setBusy(false);}};
  return <section className="panel settings-panel maintenance-panel"><h2>{t("后台运行与数据保护")}</h2>
    <p role="status">{translateMessage(message)}</p><fieldset disabled={busy||disabled}>
    {settings&&<><label><input type="checkbox" checked={settings.closeToTray} onChange={e=>void run(async()=>{setSettings(await window.reach.saveDesktopSettings({...settings,closeToTray:e.target.checked}));return t("已保存");})}/>{t("关闭窗口后留在托盘，继续本地定时")}</label>
    <label><input type="checkbox" disabled={!settings.loginSupported} checked={settings.openAtLogin} onChange={e=>void run(async()=>{setSettings(await window.reach.saveDesktopSettings({...settings,openAtLogin:e.target.checked}));return t("已保存");})}/>{t("开机启动（安装版）")}</label></>}
    <p className="muted">{t("电脑休眠或应用退出期间不会发布；唤醒后按错过任务策略处理。托盘菜单可完全退出。")}</p>
    <h3>{t("备份与恢复")}</h3><p>{t("自动保留最近 7 份本地索引备份，写入间隔至少一小时。完整备份包含素材、草稿和风格，不含登录凭证。")}</p>
    <div className="heading-actions"><button className="button secondary" onClick={()=>void run(async()=>{const result=await window.reach.exportBackup();return result?t("备份已保存：{0}",[result]):"";})}>{t("导出完整备份")}</button>
    <button className="button secondary" onClick={()=>void run(async()=>await window.reach.restoreBackup()?t("已恢复副本，请重新登录账号并检查草稿。"):"")}>{t("导入完整备份")}</button></div>
    <p className="muted">{t("恢复会保留当前数据，并创建副本；恢复的未完成任务不会自动发布。本地索引恢复依赖原素材文件。")}</p>
    {backups.map(b=><div className="maintenance-row" key={b.id}><span>{formatDate(b.createdAt)} · {t("{0} 项素材 · {1} 条草稿",[b.images,b.drafts])}</span><button className="text-button" onClick={()=>void run(async()=>await window.reach.restoreBackup(b.id)?t("已恢复副本，请重新登录账号并检查草稿。"):"")}>{t("恢复副本")}</button></div>)}
    <h3>{t("回收站")}</h3><p className="muted">{t("删除的素材与记录保留在本机，可恢复。恢复定时任务后需重新安排。")}</p>
    <div className="trash-list">{trash.map(item=><div className="maintenance-row" key={`${item.kind}:${item.id}`}><span>{item.name}<small>{formatDate(item.deletedAt)}</small></span><button className="text-button" onClick={()=>void run(async()=>{await window.reach.restoreTrash(item.id,item.kind);return t("已恢复");})}>{t("恢复")}</button></div>)}</div>
    {!trash.length&&<p className="muted">{t("回收站为空")}</p>}
    </fieldset></section>;
}
