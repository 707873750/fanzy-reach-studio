import { useSyncExternalStore } from "react";
import messages from "./locales/messages.json";
import runtimeMessages from "./locales/runtime-messages.json";

export const LANGUAGES = [
  { code: "zh-CN", label: "简体中文" },
  { code: "en", label: "English" },
  { code: "ja", label: "日本語" },
  { code: "ko", label: "한국어" }
] as const;
export type Language = typeof LANGUAGES[number]["code"];
const storageKey = "fanzy-reach.ui-language";
const valid = (value: unknown): value is Language => LANGUAGES.some(item => item.code === value);
let language: Language = "en";
try { const saved = localStorage.getItem(storageKey); if (valid(saved)) language = saved; } catch { /* Storage may be unavailable. */ }
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export function useLanguage() { return useSyncExternalStore(subscribe, () => language); }
export function setLanguage(next: Language) {
  if (!valid(next)) return;
  language = next;
  document.documentElement.lang = next;
  try { localStorage.setItem(storageKey, next); } catch { /* Keep the selection for this session. */ }
  listeners.forEach(listener => listener());
}
document.documentElement.lang = language;
const dictionary: Record<string, string[]> = {...messages, ...runtimeMessages};
const messageSources = new Map(Object.entries(dictionary).flatMap(([source, translations]) => translations.map(value => [value, source] as const)));
export function t(source: string, values: readonly unknown[] = []): string {
  const index = language === "en" ? 0 : language === "ja" ? 1 : language === "ko" ? 2 : -1;
  const translated = index < 0 ? source : dictionary[source]?.[index] ?? source;
  return translated.replace(/\{(\d+)\}/g, (token, index: string) => Number(index) < values.length ? String(values[Number(index)] ?? "") : token);
}
export function formatDate(value: string) { return new Date(value).toLocaleString(language); }

// Only use for application status/errors, never captions, filenames, or account names.
// Unknown server/platform diagnostics remain intact rather than being guessed at.
export function translateMessage(source: string): string {
  const clean = source.replace(/^Error: /, "").replace(/^Error invoking remote method '[^']+': (?:\w*Error: )?/, "");
  if (dictionary[clean]) return t(clean);
  const original = messageSources.get(clean);
  if (original) return t(original);
  if (clean.includes("\n")) return clean.split("\n").map(translateMessage).join("\n");
  if (clean.includes("；")) return clean.split("；").map(translateMessage).join(language === "zh-CN" ? "；" : "; ");
  const suffix = " 原草稿已保留。";
  if (clean.endsWith(suffix)) return `${translateMessage(clean.slice(0, -suffix.length))} ${t("原草稿已保留。")}`;
  const size = /^超过 ([\d.]+) MB 上限$/.exec(clean);
  if (size) return t("超过 {0} MB 上限", [size[1]]);
  const duration = /^时长须为 ([\d.]+|大于 0)–([\d.]+) 秒$/.exec(clean);
  if (duration) return t("时长须为 {0}–{1} 秒", [t(duration[1]), duration[2]]);
  const caption = /^(X|Bluesky|Instagram|TikTok|Pinterest|Facebook)：视频文案及标签合计超过应用 (\d+) 字符校验上限$/.exec(clean);
  if (caption) return t("{0}：视频文案及标签合计超过应用 {1} 字符校验上限", [caption[1], caption[2]]);
  const scheduled = /^平台已确认定时排程：(.+)。修改或取消请前往平台。$/.exec(clean);
  if (scheduled) return t("平台已确认定时排程：{0}。修改或取消请前往平台。", [Number.isFinite(Date.parse(scheduled[1])) ? formatDate(scheduled[1]) : scheduled[1]]);
  return clean;
}
