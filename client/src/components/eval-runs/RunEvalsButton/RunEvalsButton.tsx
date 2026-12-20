"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import type { EvalRunSummary } from "@devdigest/shared";
import { Button, Modal } from "@devdigest/ui";
import { ApiError } from "@/lib/api";
import { useStartEvalRun } from "@/lib/hooks/evals";
import { RunDialogBody } from "./RunDialogBody";

export interface RunEvalsButtonProps {
  agentId: string;
  agentName: string;
  model: string;
  caseCount: number;
  /** A run of this agent is running now. */
  running?: boolean;
  /** A small secondary button for a list header; the default is the primary button. */
  compact?: boolean;
  onStarted?: (run: EvalRunSummary) => void;
}

const WRAP_STYLE = { display: "inline-block", position: "relative" } as const;
const HINT_STYLE = { position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" } as const;

/** Which message the dialog shows for a failed start; 409 and 429 are worded here. */
function errorKey(error: unknown): "errorInProgress" | "errorTooMany" | "errorNoCases" | "errorOther" {
  if (error instanceof ApiError) {
    if (error.status === 409) return error.code === "eval_no_cases" ? "errorNoCases" : "errorInProgress";
    if (error.status === 429) return "errorTooMany";
  }
  return "errorOther";
}

/** Run button: disabled with a hint without cases or during a run; starts only after the dialog is confirmed. */
export function RunEvalsButton({ agentId, agentName, model, caseCount, running, compact, onStarted }: RunEvalsButtonProps) {
  const t = useTranslations("eval.runButton");
  const hintId = useId();
  const [open, setOpen] = useState(false);
  const [trials, setTrials] = useState(1);
  const start = useStartEvalRun(agentId);
  const hint = caseCount === 0 ? t("hintNoCases") : running ? t("hintRunning") : null;

  const close = () => {
    setOpen(false);
    start.reset();
  };
  const confirm = () =>
    start.mutate(
      { trials },
      {
        onSuccess: (run) => {
          close();
          onStarted?.(run);
        },
      },
    );
  const failure = start.error
    ? t(errorKey(start.error), { message: start.error instanceof Error ? start.error.message : "" })
    : null;

  return (
    <>
      <span style={WRAP_STYLE} title={hint ?? undefined}>
        <Button
          kind={compact ? "secondary" : "primary"}
          size={compact ? "sm" : "md"}
          icon="Play"
          disabled={hint !== null}
          aria-describedby={hint ? hintId : undefined}
          onClick={() => setOpen(true)}
        >
          {running ? t("running") : t("label")}
        </Button>
        {hint && (
          <span id={hintId} style={HINT_STYLE}>
            {hint}
          </span>
        )}
      </span>
      {open && (
        <Modal
          width={520}
          title={t("dialogTitle", { agent: agentName })}
          onClose={close}
          footer={
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <Button kind="ghost" onClick={close}>
                {t("cancel")}
              </Button>
              <Button kind="primary" loading={start.isPending} onClick={confirm}>
                {start.isPending ? t("starting") : t("confirm")}
              </Button>
            </div>
          }
        >
          <RunDialogBody
            agentName={agentName}
            model={model}
            caseCount={caseCount}
            trials={trials}
            onTrialsChange={setTrials}
            error={failure}
          />
        </Modal>
      )}
    </>
  );
}
