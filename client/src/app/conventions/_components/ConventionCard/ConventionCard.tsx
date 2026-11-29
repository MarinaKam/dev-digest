"use client";

import { useTranslations } from "next-intl";
import type { ConventionCandidate, ConventionStatus } from "@devdigest/shared";
import { Button, Icon, ProgressBar, TextInput } from "@devdigest/ui";
import { useToast } from "@/lib/toast";
import { CONVENTION_RULE_MAX, HIGH_CONFIDENCE } from "../../constants";
import { evidenceLabel } from "../../helpers";
import { StatusActions } from "./_components/StatusActions";
import { useRuleDraft } from "./hooks/useRuleDraft";
import { s } from "./styles";

interface ConventionCardProps {
  convention: ConventionCandidate;
  /** The evidence on GitHub (file at the cited lines). */
  githubUrl: string;
  /** A request for this card is in flight: its buttons wait. */
  busy?: boolean;
  onStatus: (status: ConventionStatus) => void;
  onRule: (rule: string) => void;
}

/**
 * One candidate (design: `ConventionCard`): the rule (click to edit), the
 * evidence file and snippet, the confidence, and Accept / Reject.
 */
export function ConventionCard({ convention, githubUrl, busy, onStatus, onRule }: ConventionCardProps) {
  const t = useTranslations("conventions");
  const toast = useToast();
  const rule = useRuleDraft(convention.rule, onRule);
  const percent = Math.round(convention.confidence * 100);
  const label = evidenceLabel(convention);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(convention.evidence_snippet);
      toast.success(t("card.copied"));
    } catch {
      /* Clipboard refused (insecure context): nothing to undo. */
    }
  };

  return (
    <article style={s.card(convention.status)} aria-label={convention.rule}>
      <div style={s.row}>
        <div style={s.main}>
          {rule.draft === null ? (
            <button type="button" style={s.rule} title={t("card.editRule")} onClick={rule.edit}>
              {convention.rule}
            </button>
          ) : (
            <div>
              <TextInput
                aria-label={t("card.ruleLabel")}
                value={rule.draft}
                onChange={rule.change}
                maxLength={CONVENTION_RULE_MAX}
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === "Enter") rule.save();
                  if (e.key === "Escape") rule.cancel();
                }}
              />
              <div style={s.editActions}>
                <Button kind="primary" size="sm" onClick={rule.save} disabled={!rule.canSave}>
                  {t("card.save")}
                </Button>
                <Button kind="ghost" size="sm" onClick={rule.cancel}>
                  {t("card.cancel")}
                </Button>
              </div>
            </div>
          )}

          <div style={s.evidence}>
            <div style={s.evidenceHeader}>
              <span className="mono" style={s.path}>
                {label}
              </span>
              <a
                href={githubUrl}
                target="_blank"
                rel="noopener noreferrer"
                style={s.githubLink}
                aria-label={t("card.openOnGithub", { path: label })}
              >
                <Icon.ExternalLink size={11} />
                {t("card.github")}
              </a>
              <button type="button" style={s.copy} onClick={copy} aria-label={t("card.copySnippet")}>
                <Icon.Copy size={12} />
              </button>
            </div>
            <pre className="mono" style={s.snippet}>
              {convention.evidence_snippet}
            </pre>
          </div>

          <div style={s.confidence}>
            <span style={s.confidenceLabel}>{t("card.confidence")}</span>
            <div style={s.confidenceBar}>
              <ProgressBar
                value={percent}
                height={5}
                color={convention.confidence >= HIGH_CONFIDENCE ? "var(--ok)" : "var(--warn)"}
              />
            </div>
            <span className="mono tnum" style={s.confidenceValue}>
              {percent}%
            </span>
          </div>
        </div>

        <StatusActions status={convention.status} busy={busy} onStatus={onStatus} />
      </div>
    </article>
  );
}
