import crypto from "node:crypto";
import { getStore, persistStore } from "./store";
import { assertNotPublishing } from "./browser-publisher";
import { buildSeriesPlan, canPlanSeriesDraft, validateSeriesSlots } from "../shared/series-plan";
import { publishIssues } from "../shared/publish-checks";
import { getAccount } from "./accounts";
import type { ContentSeries, SeriesInput, SeriesPlanEntry, SeriesPlanRequest } from "../shared/types";

export function listContentSeries() { return getStore().settings.contentSeries || []; }
function findSeries(id: string) {
  const series = listContentSeries().find(s => s.id === id);
  if (!series) throw new Error("内容系列不存在，请刷新后重试");
  return series;
}
export async function saveContentSeries(input: SeriesInput) {
  if (!input || typeof input.name !== "string" || !input.name.trim() || input.name.trim().length > 60) throw new Error("系列名称须为 1 至 60 个字符");
  const slots = validateSeriesSlots(input.slots);
  const existing = input.id === undefined ? undefined : findSeries(input.id);
  const all = listContentSeries();
  if (!existing && all.length >= 50) throw new Error("最多创建 50 个内容系列");
  if (all.some(s => s.id !== existing?.id && s.name === input.name.trim())) throw new Error("内容系列名称已存在");
  const series: ContentSeries = {id:existing?.id || crypto.randomUUID(), name:input.name.trim(), slots, paused:existing?.paused || false};
  getStore().settings.contentSeries = existing ? all.map(s => s.id === existing.id ? series : s) : [...all, series];
  try { await persistStore(); } catch (error) { getStore().settings.contentSeries = all; throw error; }
  return series;
}
export async function pauseContentSeries(id: string, paused: boolean) {
  if (typeof paused !== "boolean") throw new Error("无效的系列状态");
  const series = findSeries(id), drafts = getStore().drafts.filter(d => d.seriesId === id);
  drafts.forEach(d => assertNotPublishing(d.id));
  if (!paused && drafts.some(d => d.status === "local_scheduled" && (!Number.isFinite(Date.parse(d.publishAt || "")) || Date.parse(d.publishAt!) < Date.now()+300000))) throw new Error("请先重新安排已过期或即将到期的系列任务，再恢复系列");
  const previous = series.paused;
  series.paused = paused;
  try { await persistStore(); } catch (error) { series.paused = previous; throw error; }
}
export function previewSeriesPlan(input: SeriesPlanRequest) {
  if (!input || typeof input.seriesId !== "string") throw new Error("内容系列不存在，请刷新后重试");
  const series = findSeries(input.seriesId), store = getStore();
  const result = buildSeriesPlan(input.draftIds, series.slots, input.start, store.drafts);
  for (const id of input.draftIds) {
    assertNotPublishing(id);
    const draft = store.drafts.find(d => d.id === id);
    if (!draft || !canPlanSeriesDraft(draft)) throw new Error("只能安排未提交或尚未执行的本地草稿");
    if (draft.seriesId && draft.seriesId !== series.id) throw new Error("所选草稿属于其他内容系列");
  }
  return result;
}
export async function applySeriesPlan(input: SeriesPlanRequest, preview: SeriesPlanEntry[], activate: boolean) {
  if (typeof activate !== "boolean") throw new Error("无效的系列状态");
  const result = previewSeriesPlan(input);
  if (JSON.stringify(preview) !== JSON.stringify(result)) throw new Error("排期预览已变化，请重新预览后确认");
  const store = getStore(), selected = result.map(row => store.drafts.find(d => d.id === row.draftId)!);
  if (activate) for (const draft of selected) {
    getAccount(draft.platform, draft.accountId);
    const issues = publishIssues(draft, store.images);
    if (issues.length) throw new Error(issues.map(i => i.message).join("；"));
  }
  const previous = selected.map(d => ({...d}));
  result.forEach((row, i) => Object.assign(selected[i], {
    seriesId:input.seriesId, publishAt:row.publishAt, xScheduledAt:selected[i].platform === "x" ? row.publishAt : null,
    status:activate ? "local_scheduled" : "draft", scheduleMode:activate ? "local" : null,
    scheduledAt:null, browserPublish:undefined, updatedAt:new Date().toISOString()
  }));
  try { await persistStore(); } catch (error) {
    selected.forEach((draft,i) => {
      for (const key of Object.keys(draft)) Reflect.deleteProperty(draft,key);
      Object.assign(draft,previous[i]);
    });
    throw error;
  }
}
