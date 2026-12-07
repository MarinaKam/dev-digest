/* TraceBody — the Trace tab content: Configuration, Stats, Findings, Prompt
   assembly, Tool calls, and Raw output sections for one persisted RunTrace. */
"use client";

import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import type { RunTrace, FindingRecord } from "@devdigest/shared";
import { PROMPT_COLORS } from "../../constants";
import { formatCompactTokens, formatSeconds, formatTokens } from "../../helpers";
import { formatCost } from "../../../../../helpers";
import { s } from "../../styles";
import { TraceSection } from "../TraceSection";
import { ToolCallRow } from "../ToolCallRow";
import { PromptBlock } from "../PromptBlock";
import { FindingsSection } from "../FindingsSection";
import { Row } from "../Row";
import { Stat } from "../Stat";

interface TraceBodyProps {
  trace: RunTrace;
  findings: FindingRecord[];
}

/** Value of the "Specs read" row: sent paths, their token total, then skipped paths. */
function SpecsRead({ trace }: { trace: RunTrace }) {
  const t = useTranslations("runs");
  const specsTokens = trace.prompt_assembly.specs_tokens;
  const specsMissing = trace.specs_missing ?? [];
  return (
    <div style={s.specsWrap}>
      {trace.specs_read.length === 0 && specsMissing.length === 0 ? (
        <span style={s.specsNone}>{t("trace.config.none")}</span>
      ) : (
        <>
          {trace.specs_read.map((sp, i) => (
            <span key={i} className="mono" style={s.spec}>
              {sp}
            </span>
          ))}
          {specsTokens != null && (
            <span style={s.specsNone}>
              {`· ${t("trace.config.specsTokens", { count: formatCompactTokens(specsTokens) })}`}
            </span>
          )}
          {specsMissing.map((sp) => (
            <span key={sp} className="mono" style={s.spec}>
              {`${sp} (${t("trace.config.skipped")})`}
            </span>
          ))}
        </>
      )}
    </div>
  );
}

export function TraceBody({ trace, findings }: TraceBodyProps) {
  const t = useTranslations("runs");
  const stats = trace.stats;
  const pa = trace.prompt_assembly;
  // "Skills (dynamic) · 1200 tokens · a@v1, b@v3": only the parts the trace carries.
  const skillsLabel = [
    t("trace.prompt.skills"),
    pa.skills_tokens != null ? t("trace.prompt.skillsTokens", { count: pa.skills_tokens }) : null,
    pa.skills_used?.length ? pa.skills_used.map((u) => `${u.name}@v${u.version}`).join(", ") : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <>
      <TraceSection icon="Settings" title={t("trace.configuration")}>
        <div style={s.configList}>
          <Row label={t("trace.config.model")}>
            <span className="mono" style={s.configModel}>
              {trace.config.model}
            </span>
          </Row>
          <Row label={t("trace.config.provider")}>
            <span className="mono" style={s.configProvider}>
              {trace.config.provider ?? "—"}
            </span>
          </Row>
          <Row label={t("trace.config.skillsLoaded")}>
            <div style={s.specsWrap}>
              {(trace.prompt_assembly.skills_used ?? []).length === 0 ? (
                <span style={s.specsNone}>{t("trace.config.none")}</span>
              ) : (
                (trace.prompt_assembly.skills_used ?? []).map((sk) => (
                  <span key={sk.name} className="mono" style={s.spec}>
                    {`${sk.name}@v${sk.version}`}
                  </span>
                ))
              )}
            </div>
          </Row>
          <Row label={t("trace.config.memoryPulled")}>
            <span>{t("trace.config.items", { count: trace.memory_pulled.length })}</span>
          </Row>
          <Row label={t("trace.config.specsRead")}>
            <SpecsRead trace={trace} />
          </Row>
        </div>
      </TraceSection>

      <TraceSection
        icon="Gauge"
        title={t("trace.stats")}
        right={
          <Badge color="var(--ok)" bg="var(--ok-bg)" icon="Check">
            {stats.grounding}
          </Badge>
        }
      >
        <div style={s.statsRow}>
          <Stat label={t("trace.stat.duration")} val={formatSeconds(stats.duration_ms)} />
          <Stat label={t("trace.stat.tokens")} val={formatTokens(stats.tokens_in, stats.tokens_out)} />
          <Stat label={t("trace.stat.cost")} val={formatCost(stats.cost_usd)} />
          <Stat label={t("trace.stat.findings")} val={stats.findings} />
        </div>
      </TraceSection>

      <FindingsSection findings={findings} />

      <TraceSection icon="FileText" title={t("trace.promptAssembly")} defaultOpen={false}>
        <PromptBlock label={t("trace.prompt.system")} text={trace.prompt_assembly.system} color={PROMPT_COLORS.system} />
        {trace.prompt_assembly.skills != null && (
          <PromptBlock label={skillsLabel} text={trace.prompt_assembly.skills} color={PROMPT_COLORS.skills} />
        )}
        {trace.prompt_assembly.memory != null && (
          <PromptBlock label={t("trace.prompt.memory")} text={trace.prompt_assembly.memory} color={PROMPT_COLORS.memory} />
        )}
        {trace.prompt_assembly.repo_map != null && (
          <PromptBlock label={t("trace.prompt.repoMap")} text={trace.prompt_assembly.repo_map} color={PROMPT_COLORS.repoMap} />
        )}
        {trace.prompt_assembly.specs != null && (
          <PromptBlock label={t("trace.prompt.specs")} text={trace.prompt_assembly.specs} color={PROMPT_COLORS.specs} />
        )}
        {trace.prompt_assembly.callers != null && (
          <PromptBlock label={t("trace.prompt.callers")} text={trace.prompt_assembly.callers} color={PROMPT_COLORS.callers} />
        )}
        <PromptBlock label={t("trace.prompt.user")} text={trace.prompt_assembly.user} color={PROMPT_COLORS.user} />
      </TraceSection>

      <TraceSection
        icon="Wrench"
        title={t("trace.toolCalls")}
        right={<Badge color="var(--text-muted)">{trace.tool_calls.length}</Badge>}
      >
        {trace.tool_calls.length === 0 ? (
          <span style={s.noToolCalls}>{t("trace.noToolCalls")}</span>
        ) : (
          trace.tool_calls.map((tc, i) => <ToolCallRow key={i} tc={tc} />)
        )}
      </TraceSection>

      <TraceSection icon="Code" title={t("trace.rawOutput")} defaultOpen={false}>
        <pre className="mono" style={s.rawPre}>
          {trace.raw_output || "—"}
        </pre>
      </TraceSection>
    </>
  );
}
