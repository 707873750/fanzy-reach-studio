import { useMemo, useState } from "react";
import type { Draft, PlatformAccount } from "../../shared/types";
import { defaultAccountId } from "../../shared/accounts";
import { needsPublishingAttention, publishingReport } from "../../shared/publishing-report";
import { t, formatDate, translateMessage } from "./i18n";
import { accountLabel } from "./Accounts";
export default function Operations({drafts,accounts,busy,onOpen,onLogs}:{drafts:Draft[];accounts:PlatformAccount[];busy:boolean;onOpen:(draft:Draft)=>void;onLogs:(id:string)=>void}) {
  const [tab,setTab]=useState("exceptions"),[platform,setPlatform]=useState(""),[account,setAccount]=useState(""),[topic,setTopic]=useState(""),[since,setSince]=useState("");
  const [working,setWorking]=useState(false),[message,setMessage]=useState("");
  const filtered=useMemo(()=>drafts.filter(d=>(!platform||d.platform===platform)&&(!account||(d.accountId||defaultAccountId(d.platform))===account)&&(!topic||d.hashtags.some(tag=>tag.toLowerCase().includes(topic.toLowerCase())))&&(!since||Date.parse(d.updatedAt)>=Date.parse(since))),[drafts,platform,account,topic,since]);
  const report=publishingReport(filtered),exceptions=filtered.filter(needsPublishingAttention);
  const run=async(fn:()=>Promise<void>)=>{setWorking(true);setMessage("");try{await fn();}catch(e){setMessage(String(e));}finally{setWorking(false);}};
  return <section className="panel operations-panel"><h1>{t("发布运营")}</h1><div className="heading-actions"><button className="button secondary" aria-pressed={tab==="exceptions"} onClick={()=>setTab("exceptions")}>{t("异常任务中心")}</button><button className="button secondary" aria-pressed={tab==="report"} onClick={()=>setTab("report")}>{t("发布复盘")}</button></div>
    <div className="report-filters"><select aria-label={t("全部平台")} value={platform} onChange={e=>{setPlatform(e.target.value);setAccount("");}}><option value="">{t("全部平台")}</option>{["x","instagram","pinterest","tiktok","bluesky","facebook"].map(p=><option key={p}>{p}</option>)}</select>
    <select aria-label={t("全部账号")} value={account} onChange={e=>setAccount(e.target.value)}><option value="">{t("全部账号")}</option>{accounts.filter(a=>!platform||a.platform===platform).map(a=><option key={a.id} value={a.id}>{accountLabel(a)}</option>)}</select>
    <input placeholder={t("按话题标签筛选")} value={topic} onChange={e=>setTopic(e.target.value)}/><label>{t("起始日期")}<input type="date" value={since} onChange={e=>setSince(e.target.value)}/></label></div>
    <p role="status">{translateMessage(message)}</p>
    {tab==="exceptions"?<><p className="muted">{t("待核对任务请先到平台确认结果，再打开任务处理；此处不会自动重发。")}</p><div className="exception-list">{exceptions.map(d=><article className="maintenance-row" key={d.id}><div><strong>{d.platform} · {accountLabel(accounts.find(a=>a.id===(d.accountId||defaultAccountId(d.platform))))} · {t(d.browserPublish?.state==="uncertain"?"待核对":"需要处理")}</strong><p>{d.title||d.caption.slice(0,80)}</p><p>{translateMessage(d.browserPublish!.message)}</p><small>{formatDate(d.updatedAt)}</small></div><div><button className="text-button" disabled={busy} onClick={()=>onOpen(d)}>{t("查看任务")}</button><button className="text-button" onClick={()=>onLogs(d.id)}>{t("查看任务日志")}</button></div></article>)}</div>{!exceptions.length&&<p>{t("没有需要处理的任务")}</p>}</>:<>
      <p className="muted">{t("按保留任务的最近状态统计，日期按记录更新时间筛选；不代表逐次尝试成功率。平台排程与未执行任务不计入成功率。")}</p>
      <div className="stats-grid">{[["已发布",report.published],["失败，需处理",report.failed],["待核对",report.uncertain],["成功率",report.successRate===null?"—":`${report.successRate}%`]].map(([label,value])=><div className="stat-card" key={label}><span>{t(String(label))}</span><strong>{value}</strong></div>)}</div>
      <h3>{t("失败原因")}</h3>{report.reasons.map(([reason,count])=><p key={reason}>{translateMessage(reason)} · {count}</p>)}
      <div className="heading-actions"><button className="button secondary" disabled={busy||working} onClick={()=>void run(async()=>{if(await window.reach.exportReport())setMessage(t("报表已导出"));})}>{t("导出全部记录 CSV")}</button></div>
    </>}
  </section>;
}
