import type { Draft, ImageAsset, PlatformAccount } from "../../shared/types";
import { publishIssues, publishOutcome, publishText } from "../../shared/publish-checks";
import { defaultAccountId } from "../../shared/accounts";
import { accountLabel } from "./Accounts";
import { translateMessage, formatDate, t } from "./i18n";

export function selectionIssues(draft: Draft, images: ImageAsset[], accounts: PlatformAccount[], now: number) {
  const issues = publishIssues(draft, images);
  if (!accounts.some(a => !a.deletedAt && a.platform === draft.platform && a.id === (draft.accountId || defaultAccountId(draft.platform)))) issues.push({message:"发布账号不可用，请重新选择。"});
  const time = draft.publishAt || draft.xScheduledAt;
  if (time && (!Number.isFinite(Date.parse(time)) || Date.parse(time) < now + 300000)) issues.push({message:"定时发布时间必须至少在 5 分钟以后"});
  return issues;
}

export default function PublishChecks({drafts, images, accounts, now, onEdit}: {
  drafts: Draft[]; images: ImageAsset[]; accounts: PlatformAccount[]; now: number; onEdit: (id: string) => void;
}) {
  if (!drafts.length) return null;
  return <section className="publish-checks" aria-label={t("发布前检查")}>
    <h3>{t("发布前检查")}</h3>
    <p className="muted">{t("提交时会保存当前草稿的修改。登录有效性与平台权限将在执行时检查。")}</p>
    <div className="publish-check-list">{drafts.map(draft => {
      const issues = selectionIssues(draft, images, accounts, now);
      const account = accounts.find(a => a.id === (draft.accountId || defaultAccountId(draft.platform)));
      const time = draft.publishAt || draft.xScheduledAt;
      return <article key={draft.id} className={issues.length ? "check-row has-issues" : "check-row"}>
        <div><strong>{draft.platform} · {accountLabel(account)}</strong><small>{t("{0} 项素材", [draft.imageIds.length])} · {t("正文与标签 {0} 字符", [[...new Intl.Segmenter(undefined, {granularity:"grapheme"}).segment(publishText(draft))].length])}</small>
          <small>{time && Number.isFinite(Date.parse(time)) ? `${formatDate(time)} · ${t(["tiktok","bluesky","facebook"].includes(draft.platform) ? "本地定时，需保持应用运行" : "优先平台排程，不可用时转本地定时")}` : t("立即发布")}</small>
          {!account?.sessionSavedAt && <small>{t("尚未记录登录时间，请先核对账号登录。")}</small>}
          {draft.platform === "tiktok" && <small>{t("谁可以看")}：{t(draft.tiktokPrivacy === "public" ? "所有人" : "仅自己")}</small>}
          {issues.map((issue, i) => <p role="alert" key={i}>{issue.args ? t(issue.message, issue.args) : translateMessage(issue.message)}</p>)}
        </div><button className="text-button" onClick={() => onEdit(draft.id)}>{t("查看草稿")}</button>
      </article>;
    })}</div>
  </section>;
}

export function PublishResults({drafts, onOpen, onDismiss}: {drafts: Draft[]; onOpen: (draft: Draft) => void; onDismiss: () => void}) {
  if (!drafts.length) return null;
  const outcomes = [...new Set(drafts.map(publishOutcome))];
  return <section className="panel publish-results" aria-label={t("本次发布结果")}>
    <div className="panel-heading"><h2>{t("本次发布结果")}</h2><button className="text-button" onClick={onDismiss}>{t("收起")}</button></div>
    <div className="result-totals">{outcomes.map(outcome => <span key={outcome}>{t(outcome)} <strong>{drafts.filter(d => publishOutcome(d) === outcome).length}</strong></span>)}</div>
    <div className="publish-check-list">{drafts.map(draft => <article className="check-row" key={draft.id}><div><strong>{draft.platform} · {draft.title || draft.caption.slice(0, 60) || t("未填写文案")}</strong><small>{t(publishOutcome(draft))}</small>{draft.browserPublish?.message && <p>{translateMessage(draft.browserPublish.message)}</p>}</div><button className="text-button" onClick={() => onOpen(draft)}>{t("查看并处理")}</button></article>)}</div>
  </section>;
}
