/* CaseTrialResult — the result of the test run, shown in the dialog; scrolled into view when it arrives, no focus moves. */
"use client";

import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { TrialBlock } from "@/components/eval-runs";
import type { CaseTrial } from "./hooks/useCaseTrial";

export function CaseTrialResult({ trial }: { trial: CaseTrial }) {
  const t = useTranslations("evalCase.trial");
  const ref = useRef<HTMLElement>(null);
  const { result, id } = trial;
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll once per new result, keyed by the test run id
  useEffect(() => {
    if (id) ref.current?.scrollIntoView?.({ block: "start" });
  }, [id]);
  if (!result) return null;
  return (
    <section
      ref={ref}
      aria-label={t("resultTitle")}
      style={{ marginTop: 20, paddingTop: 12, borderTop: "1px solid var(--border)" }}
    >
      <h3 style={{ margin: 0, fontSize: 14 }}>{t("resultTitle")}</h3>
      {trial.model && <p style={{ margin: "2px 0 0", fontSize: 12, color: "var(--text-secondary)" }}>{t("model", { model: trial.model })}</p>}
      <TrialBlock result={result} numbered={false} />
    </section>
  );
}
