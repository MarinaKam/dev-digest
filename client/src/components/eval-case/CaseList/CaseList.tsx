/* CaseList — the eval cases of one agent, "N / M passing" (cases with an outcome) and the size of the set. */
"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Badge, Button } from "@devdigest/ui";
import type { EvalCase } from "@devdigest/shared";
import { passingCount } from "@/lib/eval-metrics";
import { CaseRow } from "./CaseRow";

export interface CaseListProps {
  cases: EvalCase[];
  onNew: () => void;
  onEdit: (evalCase: EvalCase) => void;
  /** An action placed left of "New eval case". */
  actions?: ReactNode;
}

export function CaseList({ cases, onNew, onEdit, actions }: CaseListProps) {
  const t = useTranslations("evalCase.list");
  const { passed, withOutcome, total } = passingCount(cases);
  return (
    <section aria-label={t("title")}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <h3 style={{ fontSize: 15, margin: 0, whiteSpace: "nowrap" }}>{t("title")}</h3>
        <Badge>{t("passing", { passed, withOutcome })}</Badge>
        <Badge>{t("size", { count: total })}</Badge>
        <span style={{ marginLeft: "auto", display: "inline-flex", gap: 8, alignItems: "center" }}>
          {actions}
          <Button kind="primary" size="sm" icon="Plus" onClick={onNew}>
            {t("new")}
          </Button>
        </span>
      </div>
      {cases.length === 0 ? (
        <p style={{ fontSize: 13, color: "var(--text-secondary)" }}>{t("empty")}</p>
      ) : (
        <ul style={{ margin: 0, padding: 0 }}>
          {cases.map((c) => (
            <CaseRow key={c.id} evalCase={c} onEdit={onEdit} />
          ))}
        </ul>
      )}
    </section>
  );
}
