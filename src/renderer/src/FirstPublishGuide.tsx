import { useEffect, useState } from "react";
import { Check, ArrowRight } from "lucide-react";
import type { Draft, ImageAsset, PlatformAccount } from "../../shared/types";
import { t } from "./i18n";

export const GUIDE_STEPS = ["account", "media", "copy", "submit", "result"] as const;
export type GuideStep = typeof GUIDE_STEPS[number];
const storageKey = "fanzy-reach.first-publish.v1";
type GuideState = { initialized: boolean; dismissed: boolean; completed: GuideStep[] };

function readState(): GuideState {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) || "null");
    if (value && typeof value.dismissed === "boolean" && Array.isArray(value.completed)) {
      return {initialized:true, dismissed:value.dismissed, completed:GUIDE_STEPS.filter(step => value.completed.includes(step))};
    }
  } catch { /* An unavailable or invalid preference does not block the app. */ }
  return {initialized:false, dismissed:false, completed:[]};
}

export default function FirstPublishGuide({ready, accounts, images, drafts, viewingHistory, openRequest, disabled, onNavigate}: {
  ready: boolean; accounts: PlatformAccount[]; images: ImageAsset[]; drafts: Draft[];
  viewingHistory: boolean; openRequest: number; disabled: boolean; onNavigate: (step: GuideStep) => void;
}) {
  const [state, setState] = useState(readState);
  const [storageFailed, setStorageFailed] = useState(false);
  const published = drafts.some(d => d.status === "published" || d.browserPublish?.state === "succeeded");
  useEffect(() => {
    if (!ready) return;
    const observed: Record<GuideStep, boolean> = {
      account: published || accounts.some(a => !a.deletedAt && Boolean(a.sessionSavedAt)),
      media: published || images.length > 0,
      copy: published || drafts.some(d => Boolean(d.caption.trim() || d.title.trim() || d.hashtags.length)),
      submit: published || drafts.some(d => Boolean(d.browserPublish?.submittedAt) || d.status === "local_scheduled" || d.status === "platform_scheduled" || d.browserPublish?.state === "scheduled"),
      result: published && viewingHistory
    };
    setState(old => {
      const completed = GUIDE_STEPS.filter(step => old.completed.includes(step) || observed[step]);
      const dismissed = old.initialized ? old.dismissed : published;
      if (old.initialized && completed.join() === old.completed.join() && dismissed === old.dismissed) return old;
      return {initialized:true, dismissed, completed};
    });
  }, [ready, accounts, images, drafts, viewingHistory, published]);
  useEffect(() => {
    if (!state.initialized) return;
    try { localStorage.setItem(storageKey, JSON.stringify({dismissed:state.dismissed, completed:state.completed})); setStorageFailed(false); }
    catch { setStorageFailed(true); }
  }, [state]);
  useEffect(() => {
    if (openRequest > 0) setState(old => ({...old, dismissed:false}));
  }, [openRequest]);

  if (!ready || !state.initialized || state.dismissed) return null;
  const labels = [t("连接平台账号"), t("导入素材"), t("准备文案"), t("预览并发布"), t("查看结果")];
  const descriptions = [
    t("先连接一个社交平台账号。登录后点击「完成登录 / 关闭窗口」保存；应用 AI 账户与平台账号相互独立。"),
    t("导入一张图片或一条视频，选择要发布的素材。"),
    t("选择平台和账号，填写文案并创建草稿；已有草稿可继续编辑。AI 为可选功能，也可以手动填写。"),
    t("检查草稿预览、账号和发布前提示，再勾选草稿并提交。引导不会替你发布。"),
    t("打开发布记录查看成功结果；失败或待确认任务请先核对。排程成功不代表已经发布。")
  ];
  const next = GUIDE_STEPS.findIndex(step => !state.completed.includes(step));
  const done = next === -1;
  return <section className="first-publish-guide" aria-label={t("首次发布引导")}>
    <header><div><strong>{done ? t("首次发布流程已完成") : t("完成你的首次发布")}</strong><p>{t("已完成 {0}/5 步，进度保存在本机。", [state.completed.length])}</p></div>
      <button className="text-button" onClick={() => setState(old => ({...old, dismissed:true}))}>{done ? t("收起引导") : t("暂时跳过")}</button>
    </header>
    <progress max={5} value={state.completed.length} aria-label={t("首次发布进度")}/>
    <ol>{GUIDE_STEPS.map((step, index) => <li key={step}><button type="button" disabled={disabled} data-guide-step={step} aria-current={index === next ? "step" : undefined} onClick={() => onNavigate(step)}>
      <span className={state.completed.includes(step) ? "guide-step-number is-complete" : "guide-step-number"}>{state.completed.includes(step) ? <Check size={14}/> : index + 1}</span>
      <span>{labels[index]}<small>{state.completed.includes(step) ? t("已完成") : index === next ? t("下一步") : t("待完成")}</small></span>
    </button></li>)}</ol>
    <footer><p>{done ? t("之后可随时从顶部「首次发布」重新打开此清单。") : descriptions[next]}</p>
      {!done && <button className="button primary small" disabled={disabled} onClick={() => onNavigate(GUIDE_STEPS[next])}>{labels[next]}<ArrowRight size={14}/></button>}
    </footer>
    {storageFailed && <p role="status">{t("本机偏好暂时无法保存，引导进度仅在本次打开期间保留。")}</p>}
  </section>;
}
