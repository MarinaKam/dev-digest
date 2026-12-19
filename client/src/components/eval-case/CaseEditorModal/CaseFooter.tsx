/* CaseFooter — what "Run case" does, the state of the test run, and Cancel, Run case, Save. */
"use client";

import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { CaseTrial } from "./hooks/useCaseTrial";

export interface CaseFooterProps {
  trial: CaseTrial;
  /** The finished test run is of an earlier content. */
  stale: boolean;
  /** A save now stores the result of the test run. */
  saved: boolean;
  runError: string | null;
  saveLabel: string;
  pending: boolean;
  onCancel: () => void;
  onRun: () => void;
  onSave: () => void;
}

const NOTE = { margin: 0, fontSize: 12, color: "var(--text-secondary)" } as const;

/** The live line: running, lost, stale or will-be-saved; empty before the first test run. */
function statusKey(trial: CaseTrial, stale: boolean, saved: boolean): string | null {
  if (trial.phase === "running") return "running";
  if (trial.phase === "lost") return trial.gone ? "lostGone" : "lostError";
  if (stale) return "stale";
  return saved ? "willSave" : null;
}

export function CaseFooter({ trial, stale, saved, runError, saveLabel, pending, onCancel, onRun, onSave }: CaseFooterProps) {
  const t = useTranslations("evalCase");
  const key = statusKey(trial, stale, saved);
  const running = trial.phase === "running";
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <p style={NOTE}>{t("editor.runHint")}</p>
      {runError && (
        <p role="alert" style={{ ...NOTE, color: "var(--crit)" }}>
          {runError}
        </p>
      )}
      <p role="status" style={NOTE}>
        {key ? t(`trial.${key}`) : ""}
      </p>
      <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
        <Button kind="ghost" onClick={onCancel}>
          {t("editor.cancel")}
        </Button>
        <Button kind="secondary" icon="Play" onClick={onRun} disabled={running}>
          {running ? t("editor.running") : t("editor.run")}
        </Button>
        <Button kind="primary" onClick={onSave} disabled={pending}>
          {pending ? t("editor.saving") : saveLabel}
        </Button>
      </div>
    </div>
  );
}
