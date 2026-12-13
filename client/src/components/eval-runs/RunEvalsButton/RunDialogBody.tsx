import { useTranslations } from "next-intl";

export interface RunDialogBodyProps {
  agentName: string;
  model: string;
  caseCount: number;
  trials: number;
  onTrialsChange: (trials: number) => void;
  error: string | null;
}

const MAX_TRIALS = 5;
const TRIAL_OPTIONS = Array.from({ length: MAX_TRIALS }, (_, i) => i + 1);
const BODY_STYLE = { display: "flex", flexDirection: "column", gap: 12, padding: "16px 24px", fontSize: 13 } as const;
const ROW_STYLE = { display: "flex", justifyContent: "space-between", gap: 12 } as const;
const MUTED_STYLE = { color: "var(--text-secondary)", margin: 0 } as const;
const ERROR_STYLE = { color: "var(--crit)", margin: 0 } as const;
const LIST_STYLE = { margin: "4px 0 0", paddingLeft: 18 } as const;

/** The facts of a run before it starts: agent, model, cases, trials, the smallest call count. */
export function RunDialogBody({ agentName, model, caseCount, trials, onTrialsChange, error }: RunDialogBodyProps) {
  const t = useTranslations("eval.runButton");
  const trialsId = "eval-run-trials";
  return (
    <div style={BODY_STYLE}>
      <div style={ROW_STYLE}>
        <span>{t("agent")}</span>
        <strong>{agentName}</strong>
      </div>
      <div style={ROW_STYLE}>
        <span>{t("model")}</span>
        <strong>{model}</strong>
      </div>
      <div style={ROW_STYLE}>
        <span>{t("cases")}</span>
        <strong>{caseCount}</strong>
      </div>
      <div style={ROW_STYLE}>
        <label htmlFor={trialsId}>{t("trials")}</label>
        <select id={trialsId} value={trials} onChange={(e) => onTrialsChange(Number(e.target.value))}>
          {TRIAL_OPTIONS.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </div>
      <p style={{ margin: 0, fontWeight: 600 }}>
        {t("minCalls", { count: caseCount * trials, cases: caseCount, trials })}
      </p>
      <p style={MUTED_STYLE}>{t("addedCalls")}</p>
      <div>
        <span style={MUTED_STYLE}>{t("notSentTitle")}</span>
        <ul style={LIST_STYLE}>
          <li>{t("notSent.repoMap")}</li>
          <li>{t("notSent.callers")}</li>
          <li>{t("notSent.intent")}</li>
          <li>{t("notSent.projectContext")}</li>
        </ul>
      </div>
      {error && (
        <p role="alert" style={ERROR_STYLE}>
          {error}
        </p>
      )}
    </div>
  );
}
