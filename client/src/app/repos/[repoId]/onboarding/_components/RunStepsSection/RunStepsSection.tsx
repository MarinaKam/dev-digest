"use client";

import { useTranslations } from "next-intl";
import type { OnboardingRunStep } from "@devdigest/shared";
import { useCopyFeedback } from "@/lib/hooks/useCopyFeedback";
import { s } from "./styles";

interface RunStepsSectionProps {
  steps: readonly OnboardingRunStep[];
}

function RunStep({ step }: { step: OnboardingRunStep }) {
  const t = useTranslations("onboardingTour");
  const { status, copy } = useCopyFeedback();
  const feedback = status === "copied" ? t("actions.copied") : status === "failed" ? t("actions.copyFailed") : "";

  return (
    <li>
      <div style={s.row}>
        <code className="mono" style={s.command}>
          {step.command}
        </code>
        <button
          type="button"
          style={s.copy}
          aria-label={t("actions.copyCommand", { command: step.command })}
          onClick={() => void copy(step.command)}
        >
          {t("actions.copy")}
        </button>
        <span role="status" aria-live="polite" style={s.status}>
          {feedback}
        </span>
      </div>
      {step.note && <p style={s.note}>{step.note}</p>}
    </li>
  );
}

/** Run commands with a copy button each; the clipboard gets the command only (AC-22, AC-25). */
export function RunStepsSection({ steps }: RunStepsSectionProps) {
  const t = useTranslations("onboardingTour");
  if (steps.length === 0) return <p style={s.missing}>{t("missing.runSteps")}</p>;
  return (
    <ul style={s.list}>
      {steps.map((step) => (
        <RunStep key={step.command} step={step} />
      ))}
    </ul>
  );
}
