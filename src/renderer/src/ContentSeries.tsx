import { useEffect, useState } from "react";
import type { ContentSeries as Series, Draft, PlatformAccount, SeriesPlanEntry, SeriesSlot } from "../../shared/types";
import { canPlanSeriesDraft } from "../../shared/series-plan";
import { defaultAccountId } from "../../shared/accounts";
import { accountLabel } from "./Accounts";
import { formatDate, t, translateMessage, useLanguage } from "./i18n";

function initialStart() {
  const date = new Date(Date.now()+10*60000);
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}T${String(date.getHours()).padStart(2,"0")}:${String(date.getMinutes()).padStart(2,"0")}`;
}
export default function ContentSeries({drafts, accounts, refresh, onOpenDraft}: {
  drafts: Draft[]; accounts: PlatformAccount[]; refresh: () => Promise<void>; onOpenDraft: (id: string) => void;
}) {
  const language = useLanguage();
  const [series, setSeries] = useState<Series[]>([]);
  const [id, setId] = useState("");
  const [name, setName] = useState("");
  const [slots, setSlots] = useState<SeriesSlot[]>([{weekday:1,time:"09:00"}]);
  const [selected, setSelected] = useState<string[]>([]);
  const [start, setStart] = useState(initialStart);
  const [preview, setPreview] = useState<SeriesPlanEntry[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const current = series.find(s => s.id === id);
  const rulesDirty = !current || current.name !== name.trim() || JSON.stringify(current.slots) !== JSON.stringify(slots);
  const candidates = drafts.filter(d => canPlanSeriesDraft(d) && (!d.seriesId || d.seriesId === id));
  const members = drafts.filter(d => d.seriesId === id);
  const weekdays = [1,2,3,4,5,6,0];
  const weekdayLabel = (day: number) => new Date(2026,10,22+day).toLocaleDateString(language,{weekday:"long"});
  const title = (draft?: Draft) => draft ? `${draft.platform} · ${accountLabel(accounts.find(a => a.id === (draft.accountId || defaultAccountId(draft.platform))))} · ${draft.title || draft.caption.slice(0,60) || t("未填写文案")}` : t("草稿已不存在");
  const request = () => ({seriesId:id, draftIds:selected, start:new Date(start).toISOString()});
  const load = async () => setSeries(await window.reach.listContentSeries());
  useEffect(() => { void load().catch(e => setError(String(e))); }, []);
  useEffect(() => {
    setPreview(null);
    setSelected(old => old.filter(key => drafts.some(d => d.id === key && canPlanSeriesDraft(d) && (!d.seriesId || d.seriesId === id))));
  }, [drafts,id]);
  const run = async (action: () => Promise<void>) => {
    setBusy(true); setError(""); setMessage("");
    try { await action(); } catch (e) { setPreview(null); setError(String(e)); } finally { setBusy(false); }
  };
  const choose = (value: string) => {
    const item = series.find(s => s.id === value);
    setId(value); setName(item?.name || ""); setSlots(item?.slots.map(s => ({...s})) || [{weekday:1,time:"09:00"}]);
    setSelected([]); setPreview(null); setMessage(""); setError("");
  };
  const changeSlots = (next: SeriesSlot[]) => { setSlots(next); setPreview(null); };
  const apply = (activate: boolean) => void run(async () => {
    if (!preview) return;
    await window.reach.applySeriesPlan(request(), preview, activate);
    setPreview(null); setSelected([]);
    await refresh();
    setMessage(activate ? "排期已加入本地队列；暂停的系列恢复后才会执行。" : "计划已保存，请在发布队列确认提交。所选任务的原本地定时已取消。");
  });
  return <div className="series-panel">
    <h2>{t("内容系列与批量排期")}</h2>
    <p className="muted">{t("设置每周时段，按勾选顺序填入空闲时间。每个时段安排一条草稿，自动避开已有计划。")}</p>
    <p className="series-notice">{t("系列定时由本机执行，请保持应用运行、电脑唤醒并联网。暂停不撤回已提交到平台的内容。")}</p>
    {error && <p role="alert" className="edit-error">{translateMessage(error)}</p>}
    {message && <p role="status">{t(message)}</p>}
    <fieldset disabled={busy} className="series-fieldset">
      <div className="series-layout">
        <section className="series-rules">
          <label>{t("选择内容系列")}<select value={id} onChange={e => choose(e.target.value)}>
            <option value="">{t("新建内容系列")}</option>
            {series.map(s => <option key={s.id} value={s.id}>{s.name}{s.paused ? ` · ${t("系列已暂停")}` : ""}</option>)}
          </select></label>
          <label>{t("系列名称")}<input value={name} maxLength={60} placeholder={t("例如：新品介绍、每周案例")} onChange={e => {setName(e.target.value);setPreview(null);}}/></label>
          <h3>{t("每周发布时间")}</h3>
          <p className="muted">{t("时区：{0}",[Intl.DateTimeFormat().resolvedOptions().timeZone])}</p>
          <div className="series-slots">{slots.map((slot,index) => <div className="series-slot" key={index}>
            <select aria-label={t("星期 {0}",[index+1])} value={slot.weekday} onChange={e => changeSlots(slots.map((s,i) => i===index ? {...s,weekday:Number(e.target.value)} : s))}>
              {weekdays.map(day => <option key={day} value={day}>{weekdayLabel(day)}</option>)}
            </select>
            <input aria-label={t("时段 {0}",[index+1])} type="time" value={slot.time} onChange={e => changeSlots(slots.map((s,i) => i===index ? {...s,time:e.target.value} : s))}/>
            <button className="text-button" disabled={slots.length===1} aria-label={t("删除时段 {0}",[index+1])} onClick={() => changeSlots(slots.filter((_,i) => i!==index))}>{t("删除")}</button>
          </div>)}</div>
          <div className="series-actions">
            <button className="button secondary small" disabled={slots.length>=28} onClick={() => changeSlots([...slots,{weekday:1,time:"18:00"}])}>{t("添加时段")}</button>
            <button className="button primary" disabled={!name.trim() || !rulesDirty} onClick={() => void run(async () => {
              const saved = await window.reach.saveContentSeries({id:id || undefined,name,slots});
              await load(); setId(saved.id); setName(saved.name); setSlots(saved.slots); setPreview(null); setMessage("系列规则已保存，已有排期保持不变。");
            })}>{t("保存系列规则")}</button>
          </div>
          {current && <div className="series-status">
            <strong>{t(current.paused ? "系列已暂停" : "系列已启用")}</strong>
            <button className="button secondary small" onClick={() => void run(async () => {
              await window.reach.pauseContentSeries(id,!current.paused); await load(); await refresh();
              setMessage(current.paused ? "系列已恢复" : "系列已暂停");
            })}>{t(current.paused ? "恢复系列" : "暂停系列")}</button>
          </div>}
          <p className="muted">{t("修改规则不会移动已有任务。重新勾选任务可调整排期；恢复系列前，请先重排已过期的任务。")}</p>
        </section>
        <section className="series-planner">
          <h3>{t("选择待排期草稿")}</h3>
          <p className="muted">{t("按勾选顺序排期，最多 100 条。可重新安排本系列尚未执行的本地任务。")}</p>
          <div className="series-actions">
            <button className="button secondary small" disabled={!current || !candidates.length} onClick={() => {setSelected(candidates.slice(0,100).map(d => d.id));setPreview(null);}}>{t("选择前 100 条")}</button>
            <button className="text-button" disabled={!selected.length} onClick={() => {setSelected([]);setPreview(null);}}>{t("清空选择")}</button>
            <span>{t("已选择 {0} 条",[selected.length])}</span>
          </div>
          <div className="series-drafts">{candidates.length ? candidates.map(d => <label className="series-draft" key={d.id}>
            <input type="checkbox" checked={selected.includes(d.id)} disabled={!current || (!selected.includes(d.id) && selected.length>=100)} onChange={e => {setSelected(old => e.target.checked ? [...old,d.id] : old.filter(key => key!==d.id));setPreview(null);}}/>
            <span>{selected.includes(d.id) && <b className="series-order">{selected.indexOf(d.id)+1}</b>}{title(d)}<small>{d.publishAt ? formatDate(d.publishAt) : t("尚未排期")}</small></span>
          </label>) : <p className="muted">{t("暂无可排期草稿，请先在素材库创建草稿。")}</p>}</div>
          <label>{t("排期起始时间")}<input type="datetime-local" value={start} onChange={e => {setStart(e.target.value);setPreview(null);}}/></label>
          <button className="button primary" disabled={!current || rulesDirty || !selected.length || !start} onClick={() => void run(async () => setPreview(await window.reach.previewSeriesPlan(request())))}>{t("预览批量排期")}</button>
          {rulesDirty && <p className="muted">{t("请先保存系列规则，再预览排期。")}</p>}
        </section>
      </div>
      {preview && <section className="series-preview">
        <h3>{t("排期预览")}</h3><div className="series-table-wrap"><table><thead><tr><th>{t("草稿")}</th><th>{t("计划时间")}</th></tr></thead><tbody>{preview.map((row,i) => <tr key={row.draftId}><td>{i+1}. {title(drafts.find(d => d.id===row.draftId)!)}</td><td>{formatDate(row.publishAt)}</td></tr>)}</tbody></table></div>
        <p className="muted">{t("仅保存计划会取消所选任务的原本地定时；启用本地定时后，应用将在计划时间尝试发布。")}</p>
        <div className="series-actions"><button className="button secondary" onClick={() => apply(false)}>{t("仅保存计划")}</button><button className="button primary" onClick={() => apply(true)}>{t("确认并启用本地定时")}</button></div>
      </section>}
      {current && <section className="series-members"><h3>{t("系列内容（{0}）",[members.length])}</h3><div className="series-drafts">{members.map(d => <div className="series-member" key={d.id}><span>{title(d)}<small>{d.publishAt ? formatDate(d.publishAt) : t("尚未排期")} · {t(d.status==="published" ? "已发布" : current.paused ? "系列已暂停" : d.status==="local_scheduled" ? "本地待执行" : "查看任务")}</small></span><button className="text-button" onClick={() => onOpenDraft(d.id)}>{t("查看任务")}</button></div>)}</div></section>}
    </fieldset>
  </div>;
}
