import { useTranslations } from "next-intl";
import type { EvalTrialResult } from "@devdigest/shared";
import { FindingItem } from "./FindingItem";

export interface TrialBlockProps {
  result: EvalTrialResult;
}

const LIST_STYLE = { margin: 0, padding: 0 } as const;

/** One trial of a case: pass or fail, the error, kept findings with their label, dropped ones with the reason. */
export function TrialBlock({ result }: TrialBlockProps) {
  const t = useTranslations("eval.detail");
  const verdict = result.status === "error" ? t("errored") : result.pass ? t("pass") : t("fail");
  return (
    <div style={{ marginTop: 8 }}>
      <h5 style={{ margin: 0 }}>
        {t("trial", { n: result.trial })}: {verdict}
      </h5>
      {result.error && <p role="alert">{t("errorLabel", { error: result.error })}</p>}
      {result.status === "answered" && (
        <>
          <h6 style={{ margin: "6px 0 0" }}>{t("kept")}</h6>
          {result.kept.length === 0 ? (
            <p>{t("noKept")}</p>
          ) : (
            <ul style={LIST_STYLE}>
              {result.kept.map(({ finding, label }) => (
                <FindingItem key={finding.id} finding={finding} badge={t(`labels.${label}`)} />
              ))}
            </ul>
          )}
          {result.dropped.length > 0 && (
            <>
              <h6 style={{ margin: "6px 0 0" }}>{t("dropped")}</h6>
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
