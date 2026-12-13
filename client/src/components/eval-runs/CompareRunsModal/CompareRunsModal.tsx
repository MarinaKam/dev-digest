"use client";

import { useTranslations } from "next-intl";
import type { EvalRunDetail } from "@devdigest/shared";
import { Button, Modal } from "@devdigest/ui";
import { compareWarnings } from "@/lib/eval-metrics";
import { useEvalRun } from "@/lib/hooks/evals";
import { LoadState } from "../RunDetailModal/LoadState";
import { CompareConfig } from "./CompareConfig";
import { CompareMetrics } from "./CompareMetrics";

export interface CompareRunsModalProps {
  /** The two runs; the modal puts the older one first by start time. */
  runIds: readonly [string, string];
  onClose: () => void;
}

function Warnings({ older, newer }: { older: EvalRunDetail; newer: EvalRunDetail }) {
  const t = useTranslations("eval.compare");
  const warnings = compareWarnings(older, newer);
  if (warnings.length === 0) return null;
  return (
    <ul role="alert" aria-label={t("warningsLabel")} style={{ margin: "0 0 12px", padding: "8px 8px 8px 24px", border: "1px solid var(--border)", borderRadius: 6 }}>
      {warnings.map((w) => (
        <li key={w.code}>
          {w.code === "partial"
            ? t("warnings.partial", { count: w.runIds.length })
            : t(`warnings.${w.code}`, { from: w.from, to: w.to })}
        </li>
      ))}
    </ul>
  );
}

function CompareBody({ a, b }: { a: EvalRunDetail; b: EvalRunDetail }) {
  const t = useTranslations("eval.compare");
  const [older, newer] = Date.parse(a.started_at) <= Date.parse(b.started_at) ? [a, b] : [b, a];
  return (
    <div>
      <Warnings older={older} newer={newer} />
      <h3 style={{ margin: "0 0 4px" }}>{t("metricsTitle")}</h3>
      <CompareMetrics older={older} newer={newer} />
      <CompareConfig older={older} newer={newer} />
    </div>
  );
}

/** Two runs side by side: warnings above the numbers, metrics with differences, configuration and text diffs (AC-42 to AC-44). */
export function CompareRunsModal({ runIds, onClose }: CompareRunsModalProps) {
  const t = useTranslations("eval.compare");
  const first = useEvalRun(runIds[0]);
  const second = useEvalRun(runIds[1]);
  const error = first.error ?? second.error;
  return (
    <Modal
      width={900}
      title={t("title")}
      onClose={onClose}
      footer={
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <Button kind="ghost" onClick={onClose}>
            {t("close")}
          </Button>
        </div>
      }
    >
      {first.data && second.data && !error ? (
        <CompareBody a={first.data} b={second.data} />
      ) : (
        <LoadState
          error={error}
          onRetry={() => {
            if (first.error) first.refetch();
            if (second.error) second.refetch();
          }}
        />
      )}
    </Modal>
  );
}
