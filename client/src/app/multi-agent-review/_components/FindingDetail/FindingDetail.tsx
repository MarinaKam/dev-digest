"use client";
import { useTranslations } from "next-intl";
import { Button, Markdown, SEV } from "@devdigest/ui";
import type { FindingRecord } from "@devdigest/shared";
import { useFindingAction } from "@/lib/hooks/reviews";
import { EvalCaseButton } from "@/components/eval-case/EvalCaseButton";
import { RunBadge } from "../RunBadge";
import { s, card, title } from "./styles";
import { s as common } from "../styles";

interface FindingDetailProps { finding: FindingRecord; prId: string; agentName: string }

export function FindingDetail({ finding, prId, agentName }: FindingDetailProps) {
  const t = useTranslations("multiAgent");
  const action = useFindingAction();
  const accepted = !!finding.accepted_at;
  const dismissed = !!finding.dismissed_at;
  return <article style={card(SEV[finding.severity].c, accepted || dismissed)}>
    <header style={s.header}>
      <div style={common.row}><RunBadge value={finding.severity} /><span style={common.muted}>{agentName}</span></div>
      <h3 style={title(dismissed)}>{finding.title}</h3>
      <div style={s.meta}>
        <code style={common.mono}>{finding.file}:{finding.start_line}{finding.end_line !== finding.start_line && `–${finding.end_line}`}</code>
        <span style={s.confidence}>{t("confidencePercent", { value: Math.round(finding.confidence * 100) })}</span>
      </div>
    </header>
    <div style={s.body}>
      <div style={s.prose}><Markdown>{finding.rationale}</Markdown></div>
      <details style={s.suggestion}>
        <summary style={s.suggestionLabel}>{t("suggestion")}</summary>
        <div style={s.fix}><Markdown>{finding.suggestion || t("noSuggestion")}</Markdown></div>
      </details>
      <div style={s.actions}>
        <Button kind="secondary" size="sm" icon="Check" disabled={action.isPending || accepted} onClick={() => action.mutate({ findingId: finding.id, action: "accept", prId })}>{t(accepted ? "accepted" : "accept")}</Button>
        <Button kind="ghost" size="sm" icon="X" disabled={action.isPending || dismissed} onClick={() => action.mutate({ findingId: finding.id, action: "dismiss", prId })}>{t(dismissed ? "dismissed" : "dismiss")}</Button>
        <span title={t("learnHint")}><Button kind="ghost" size="sm" icon="Lightbulb" disabled>{t("learn")}</Button></span>
        <EvalCaseButton f={finding} />
      </div>
      <p style={common.muted}>{t("learnHint")}</p>
      {action.isError && <p role="alert" style={common.error}>{t("actionError")}</p>}
    </div>
  </article>;
}
