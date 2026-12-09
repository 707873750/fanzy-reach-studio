import type { Draft, ImageAsset } from "./types";
import { assertVideoCaption, isVideo, videoIssues } from "./video-rules";
import { defaultPlatformSettings } from "./platform-defaults";

export type PublishIssue = { message: string; args?: (string | number)[] };

// Reuse the application's media rules; website/account checks still happen at publication.
export function publishIssues(draft: Draft, images: ImageAsset[]): PublishIssue[] {
  const issues: PublishIssue[] = [];
  const assets = draft.imageIds.map(id => images.find(image => image.id === id));
  if (!assets.length || assets.some(asset => !asset)) issues.push({ message: "素材缺失，请重新导入或重新创建草稿。" });
  const videos = assets.filter(asset => asset && isVideo(asset));
  if (!videos.length && assets.length > defaultPlatformSettings()[draft.platform].imagesPerDraft) issues.push({message:"图片数量超过当前平台的应用上限，请重新分组。"});
  if (draft.platform === "facebook" && draft.altText) issues.push({message:"Facebook 暂不支持自动填写替代文本，请清空后发布。"});
  if (draft.platform === "bluesky" && [...new Intl.Segmenter(undefined, {granularity:"grapheme"}).segment(publishText(draft))].length > 300) issues.push({message:"Bluesky 正文与话题合计最多 300 字符，请缩短文案"});
  if (videos.length && assets.length !== 1) issues.push({ message: "视频草稿只允许一个视频，不能混合图片" });
  for (const asset of videos) if (asset) {
    issues.push(...videoIssues(asset, draft.platform).map(message => ({ message })));
  }
  if (videos.length) {
    try { assertVideoCaption(draft); } catch (error) { issues.push({ message: (error as Error).message }); }
  }
  if (draft.platform === "pinterest" && !draft.boardName?.trim()) issues.push({ message: "请填写 Pinterest 图板名称。" });
  return issues;
}

export function publishText(draft: Draft) {
  return [draft.platform === "pinterest" || (draft.platform === "tiktok" && draft.mediaType !== "video") ? "" : draft.title, draft.caption, draft.hashtags.join(" ")].filter(Boolean).join("\n\n");
}

export const MISSED_SCHEDULE_GRACE_MS = 15 * 60 * 1000;
export function shouldHoldSchedule(draft: Draft, policy: "ask" | "catch_up" | undefined, now: number) {
  const time = Date.parse(draft.publishAt || "");
  return policy !== "catch_up" && Number.isFinite(time) && now - time > MISSED_SCHEDULE_GRACE_MS;
}

export function publishOutcome(draft: Draft) {
  if (draft.status === "published" || draft.browserPublish?.state === "succeeded") return "已发布";
  if (draft.status === "platform_scheduled" || draft.browserPublish?.state === "scheduled") return "平台已排程";
  if (draft.status === "local_scheduled") return draft.browserPublish?.state === "needs_attention" ? "已暂停，等待处理" : "本地待执行";
  if (draft.browserPublish?.state === "uncertain") return "待核对";
  if (draft.browserPublish?.state === "running") return "正在发布";
  if (draft.browserPublish?.notAttempted) return "未执行";
  return draft.browserPublish?.state === "needs_attention" ? "失败，需处理" : "未执行";
}
