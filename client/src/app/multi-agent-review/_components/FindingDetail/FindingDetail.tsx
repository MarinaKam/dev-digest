"use client";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { FindingRecord } from "@devdigest/shared";
import { useFindingAction } from "@/lib/hooks/reviews";
import { EvalCaseButton } from "@/components/eval-case/EvalCaseButton";

export function FindingDetail({ finding, prId, agentName }: { finding: FindingRecord; prId: string; agentName: string }) {
  const t = useTranslations("multiAgent");
  const action = useFindingAction();
  return <article style={{ padding: 16, border: "1px solid var(--border)", borderRadius: 8, overflowWrap: "anywhere" }}>
    <small>{agentName} · {t(finding.severity)}</small>
    <h3>{finding.title}</h3>
    <code>{finding.file}:{finding.start_line}–{finding.end_line}</code>
    <p>{t("confidence", { value: finding.confidence })}</p><p style={{ whiteSpace: "pre-wrap" }}>{finding.rationale}</p>
    <h4>{t("suggestion")}</h4><pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{finding.suggestion || t("noSuggestion")}</pre>
    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
      <Button kind="secondary" disabled={action.isPending || !!finding.accepted_at} onClick={() => action.mutate({ findingId: finding.id, action: "accept", prId })}>{t(finding.accepted_at ? "accepted" : "accept")}</Button>
      <Button kind="ghost" disabled={action.isPending || !!finding.dismissed_at} onClick={() => action.mutate({ findingId: finding.id, action: "dismiss", prId })}>{t(finding.dismissed_at ? "dismissed" : "dismiss")}</Button>
      <span title={t("learnHint")}><Button kind="ghost" disabled>{t("learn")}</Button></span>
      <EvalCaseButton f={finding} />
    </div>
    <small>{t("learnHint")}</small>
    {action.isError && <p role="alert">{t("actionError")}</p>}
  </article>;
}
