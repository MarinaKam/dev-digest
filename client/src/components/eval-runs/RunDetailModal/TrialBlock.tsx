import { useTranslations } from "next-intl";
import type { EvalTrialResult } from "@devdigest/shared";
import { Icon } from "@devdigest/ui";
import { FindingItem } from "./FindingItem";

export interface TrialBlockProps {
  result: EvalTrialResult;
  /** Put "Trial N:" before the verdict; false for the single test run of an unsaved case. */
  numbered?: boolean;
}

const LIST_STYLE = { margin: 0, padding: 0 } as const;
const SECTION_LABEL = {
  margin: "12px 0 4px",
  fontSize: 11,
  fontWeight: 600,
  letterSpacing: "0.04em",
  textTransform: "uppercase",
  color: "var(--text-muted)",
} as const;
const VERDICT_STYLE = { margin: 0, fontSize: 14, fontWeight: 600, display: "inline-flex", alignItems: "center", gap: 6 } as const;

function verdictOf(result: EvalTrialResult) {
  if (result.status === "error") return { key: "errored", Glyph: Icon.AlertTriangle, color: "var(--crit)" } as const;
  return result.pass
    ? ({ key: "pass", Glyph: Icon.CheckCircle, color: "var(--ok)" } as const)
    : ({ key: "fail", Glyph: Icon.XCircle, color: "var(--crit)" } as const);
}

/** One trial of a case: pass or fail, the error, kept findings with their label, dropped ones with the reason. */
export function TrialBlock({ result, numbered = true }: TrialBlockProps) {
  const t = useTranslations("eval.detail");
  const { key, Glyph, color } = verdictOf(result);
  return (
    <div style={{ marginTop: 12 }}>
      <h5 style={VERDICT_STYLE}>
        <Glyph size={14} aria-hidden style={{ color }} />
        <span>
          {numbered ? `${t("trial", { n: result.trial })}: ` : ""}
          {t(key)}
        </span>
      </h5>
      {result.error && <p role="alert" style={{ margin: "4px 0 0", fontSize: 13 }}>{t("errorLabel", { error: result.error })}</p>}
      {result.status === "answered" && (
        <>
          <h6 style={SECTION_LABEL}>{t("kept")}</h6>
          {result.kept.length === 0 ? (
            <p style={{ margin: 0, fontSize: 13, color: "var(--text-secondary)" }}>{t("noKept")}</p>
          ) : (
            <ul style={LIST_STYLE}>
              {result.kept.map(({ finding, label }) => (
                <FindingItem key={finding.id} finding={finding} badge={t(`labels.${label}`)} />
              ))}
            </ul>
          )}
          {result.dropped.length > 0 && (
            <>
              <h6 style={SECTION_LABEL}>{t("dropped")}</h6>
              <ul style={LIST_STYLE}>
                {result.dropped.map(({ finding, reason }) => (
                  <FindingItem key={finding.id} finding={finding} note={t("reason", { reason })} />
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </div>
  );
}
