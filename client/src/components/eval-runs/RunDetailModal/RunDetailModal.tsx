"use client";

import { useTranslations } from "next-intl";
import type { EvalRunDetail } from "@devdigest/shared";
import { Button, Modal } from "@devdigest/ui";
import { useEvalRun } from "@/lib/hooks/evals";
import { formatStarted } from "../RunHistory/helpers";
import { CaseBlock } from "./CaseBlock";
import { LoadState } from "./LoadState";

export interface RunDetailModalProps {
  runId: string;
  onClose: () => void;
}

const BODY_STYLE = { padding: 24, display: "flex", flexDirection: "column", gap: 16 } as const;

function DetailBody({ run }: { run: EvalRunDetail }) {
  const t = useTranslations("eval.detail");
  return (
    <div style={BODY_STYLE}>
      {run.error && <p role="alert" style={{ margin: 0, color: "var(--crit)", fontSize: 13 }}>{t("runError", { error: run.error })}</p>}
      {run.cases.map((snapshot) => (
        <CaseBlock
          key={snapshot.id}
          snapshot={snapshot}
          results={run.results.filter((r) => r.case_id === snapshot.id).sort((a, b) => a.trial - b.trial)}
        />
      ))}
    </div>
  );
}

/** A run per case and trial: expectation, kept findings with labels, dropped findings with reasons, errors (AC-39). */
export function RunDetailModal({ runId, onClose }: RunDetailModalProps) {
  const t = useTranslations("eval.detail");
  const query = useEvalRun(runId);
  const run = query.data;
  return (
    <Modal
      width={820}
      title={run ? t("title", { started: formatStarted(run.started_at) }) : t("titleLoading")}
      onClose={onClose}
      footer={
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <Button kind="ghost" onClick={onClose}>
            {t("close")}
          </Button>
        </div>
      }
    >
      {run ? (
        <DetailBody run={run} />
      ) : (
        <div style={{ padding: 24 }}>
          <LoadState error={query.error} onRetry={() => query.refetch()} />
        </div>
      )}
    </Modal>
  );
}
