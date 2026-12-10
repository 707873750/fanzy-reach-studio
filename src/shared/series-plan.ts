import type { Draft, SeriesPlanEntry, SeriesSlot } from "./types";
import { canEditCopy } from "./draft-copy";

export function canPlanSeriesDraft(draft: Draft) {
  return canEditCopy(draft) && ["draft", "ready", "prepared", "local_scheduled"].includes(draft.status);
}

export function validateSeriesSlots(slots: SeriesSlot[]): SeriesSlot[] {
  if (!Array.isArray(slots) || !slots.length || slots.length > 28 || slots.some(slot =>
    !slot || !Number.isInteger(slot.weekday) || slot.weekday < 0 || slot.weekday > 6 ||
    typeof slot.time !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(slot.time))) {
    throw new Error("请选择有效的每周时段，最多 28 个");
  }
  if (new Set(slots.map(s => `${s.weekday}/${s.time}`)).size !== slots.length) throw new Error("每周时段不能重复");
  return slots.map(s => ({weekday:s.weekday, time:s.time})).sort((a,b) => a.weekday-b.weekday || a.time.localeCompare(b.time));
}

// Construct local calendar dates rather than adding 24 hours across DST changes.
export function buildSeriesPlan(draftIds: string[], slots: SeriesSlot[], start: string, drafts: Draft[], now = Date.now()): SeriesPlanEntry[] {
  const rules = validateSeriesSlots(slots);
  const startTime = typeof start === "string" ? Date.parse(start) : NaN;
  if (!Number.isFinite(startTime) || startTime < now + 300000) throw new Error("排期开始时间必须至少在 5 分钟以后");
  if (!Array.isArray(draftIds) || !draftIds.length || draftIds.length > 100 || draftIds.some(id => typeof id !== "string") || new Set(draftIds).size !== draftIds.length) throw new Error("请选择 1 至 100 条不同草稿");
  const selected = new Set(draftIds);
  const occupied = new Set(drafts.filter(d => !selected.has(d.id) && d.status !== "published")
    .map(d => Date.parse(d.publishAt || d.xScheduledAt || d.scheduledAt || ""))
    .filter(Number.isFinite).map(time => Math.floor(time / 60000)));
  const base = new Date(startTime);
  const result: SeriesPlanEntry[] = [];
  for (let offset=0; offset<366*3 && result.length<draftIds.length; offset++) {
    const day = new Date(base.getFullYear(), base.getMonth(), base.getDate()+offset, 12);
    for (const rule of rules.filter(s => s.weekday === day.getDay())) {
      const [hours, minutes] = rule.time.split(":").map(Number);
      const date = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hours, minutes);
      // Skip nonexistent spring-forward times rather than silently moving them.
      if (date.getHours() !== hours || date.getMinutes() !== minutes || date.getTime()<startTime || occupied.has(Math.floor(date.getTime()/60000))) continue;
      result.push({draftId:draftIds[result.length], publishAt:date.toISOString()});
      if (result.length === draftIds.length) break;
    }
  }
  if (result.length !== draftIds.length) throw new Error("三年内没有足够的空闲时段，请增加每周时段");
  return result;
}
