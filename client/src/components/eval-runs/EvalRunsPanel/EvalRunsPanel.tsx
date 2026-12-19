"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { useEvalRuns } from "@/lib/hooks/evals";
import { CompareRunsModal } from "../CompareRunsModal";
import { RunDetailModal } from "../RunDetailModal";
import { RunHistory } from "../RunHistory";

export interface EvalRunsPanelProps {
  agentId: string;
}

/** History, and the detail and compare dialogs. */
export function EvalRunsPanel({ agentId }: EvalRunsPanelProps) {
  const t = useTranslations("eval.panel");
  const runs = useEvalRuns(agentId);
  const [openId, setOpenId] = useState<string | null>(null);
  const [pair, setPair] = useState<readonly [string, string] | null>(null);
  const list = runs.data ?? [];

  return (
    <section aria-label={t("label")} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {runs.isError ? (
        <div role="alert">
          <p>{t("error")}</p>
          <Button size="sm" onClick={() => runs.refetch()}>
            {t("retry")}
          </Button>
        </div>
      ) : runs.isLoading ? (
        <p role="status" aria-busy="true">
          {t("loading")}
        </p>
      ) : (
        <RunHistory runs={list} onOpen={setOpenId} onCompare={(older, newer) => setPair([older, newer])} />
      )}
      {openId && <RunDetailModal runId={openId} onClose={() => setOpenId(null)} />}
      {pair && <CompareRunsModal runIds={pair} onClose={() => setPair(null)} />}
    </section>
  );
}
