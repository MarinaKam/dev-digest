"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { EvalRunSummary } from "@devdigest/shared";
import { Button } from "@devdigest/ui";
import { comparePair, newestFirst, toggleSelection } from "./helpers";
import { RunHistoryRow } from "./RunHistoryRow";

export interface RunHistoryProps {
  runs: readonly EvalRunSummary[];
  onOpen: (runId: string) => void;
  /** Called with the two selected runs, older first. */
  onCompare: (olderId: string, newerId: string) => void;
}

const COLUMNS = [
  "select",
  "started",
  "status",
  "model",
  "promptVersion",
  "datasetVersion",
  "trials",
  "recall",
  "precision",
  "grounding",
  "invalidCitations",
  "casesPassed",
  "cost",
] as const;

const TABLE_STYLE = { width: "100%", borderCollapse: "collapse", fontSize: 13 } as const;
const SCROLL_STYLE = { overflowX: "auto", maxWidth: "100%" } as const;
const HEAD_STYLE = { padding: "6px 8px", verticalAlign: "bottom", textAlign: "left", color: "var(--text-secondary)", fontWeight: 500 } as const;
const BAR_STYLE = { display: "flex", alignItems: "center", gap: 10, marginBottom: 8 } as const;

/** Runs of an agent, newest first, with a Compare button for exactly two runs that have metrics. */
export function RunHistory({ runs, onOpen, onCompare }: RunHistoryProps) {
  const t = useTranslations("eval.history");
  const [selected, setSelected] = useState<string[]>([]);
  const pair = comparePair(runs, selected);

  if (runs.length === 0) return <p>{t("empty")}</p>;
  return (
    <section aria-label={t("label")}>
      <div style={BAR_STYLE}>
        <Button
          size="sm"
          disabled={!pair}
          onClick={() => pair && onCompare(pair[0], pair[1])}
        >
          {t("compare")}
        </Button>
        {!pair && <span style={{ fontSize: 12 }}>{t("compareHint")}</span>}
      </div>
      <div style={SCROLL_STYLE}>
      <table style={TABLE_STYLE}>
        <thead>
          <tr>
            {COLUMNS.map((column) => (
              <th key={column} scope="col" style={HEAD_STYLE}>
                {t(`columns.${column}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {newestFirst(runs).map((run) => (
            <RunHistoryRow
              key={run.id}
              run={run}
              selected={selected.includes(run.id)}
              onToggle={(id) => setSelected((current) => toggleSelection(current, id))}
              onOpen={onOpen}
            />
          ))}
        </tbody>
      </table>
      </div>
    </section>
  );
}
