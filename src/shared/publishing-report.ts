import type { Draft } from "./types";
import { isPublishRecord } from "./draft-lifecycle";

export function needsPublishingAttention(draft: Draft) {
  return !isPublishRecord(draft) && ["needs_attention", "uncertain"].includes(draft.browserPublish?.state || "");
}

export function publishingReport(drafts:Draft[]) {
  // Manual confirmation can leave an older browser result on the record.
  // Resolve final statuses first, so every task contributes to one bucket only.
  const records=drafts.filter(isPublishRecord);
  const scheduled=records.filter(d=>d.status!=="published"&&(d.status==="platform_scheduled"||d.browserPublish?.state==="scheduled"));
  const scheduledRecords=new Set(scheduled);
  const published=records.filter(d=>!scheduledRecords.has(d));
  const attention=drafts.filter(needsPublishingAttention);
  const failed=attention.filter(d=>d.browserPublish?.state==="needs_attention"&&!d.browserPublish.notAttempted&&d.status!=="local_scheduled");
  const uncertain=attention.filter(d=>d.browserPublish?.state==="uncertain");
  const denominator=published.length+failed.length+uncertain.length;
  const reasons=new Map<string,number>();for(const draft of failed){const reason=draft.browserPublish!.message;reasons.set(reason,(reasons.get(reason)||0)+1);}
  return {published:published.length,failed:failed.length,uncertain:uncertain.length,scheduled:scheduled.length,
    successRate:denominator?Math.round(published.length/denominator*100):null,
    reasons:[...reasons].sort((a,b)=>b[1]-a[1])};
}
