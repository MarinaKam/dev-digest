/* CaseRow — one eval case: name, type, location, severity, category, last outcome, actions (delete asks first). */
"use client";

import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { useTranslations } from "next-intl";
import { Badge, Button } from "@devdigest/ui";
import type { EvalCase } from "@devdigest/shared";
import { useDeleteEvalCase } from "@/lib/hooks/evals";

const OUTCOME_ICON = { passed: "CheckCircle", failed: "XCircle", error: "AlertTriangle" } as const;

function OutcomeText({ evalCase }: { evalCase: EvalCase }) {
  const t = useTranslations("evalCase.list");
  const o = evalCase.last_outcome;
  if (!o) return <Badge icon="Clock">{t("outcome.never")}</Badge>;
  const silent = evalCase.expectation.type === "must_not_flag";
  let detail = "";
  if (o.trials > 1) detail = t("trials", { passed: o.trials_passed, trials: o.trials });
  else if (o.outcome !== "error") detail = t(silent ? "gotSilent" : "gotFind", { matched: o.matched });
  return (
    <span style={{ display: "inline-flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
      <Badge icon={OUTCOME_ICON[o.outcome]}>{t(`outcome.${o.outcome}`)}</Badge>
      {detail && <span style={{ fontSize: 13 }}>{detail}</span>}
      {o.source === "trial" && <Badge icon="Play">{t("testRun")}</Badge>}
      {o.outdated && <Badge icon="RefreshCw">{t("outdated")}</Badge>}
    </span>
  );
}

interface CaseRowProps {
  evalCase: EvalCase;
  onEdit: (evalCase: EvalCase) => void;
}

export function CaseRow({ evalCase, onEdit }: CaseRowProps) {
  const t = useTranslations("evalCase.list");
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState(false);
  const remove = useDeleteEvalCase();
  const rowRef = useRef<HTMLLIElement>(null);
  const e = evalCase.expectation;
  const where = e.start_line == null ? t("wholeFile") : `${e.start_line}-${e.end_line}`;

  const wasAsking = useRef(false);
  useEffect(() => {
    const target = asking ? "[data-keep]" : wasAsking.current ? "[data-delete]" : null;
    wasAsking.current = asking;
    if (target) rowRef.current?.querySelector<HTMLElement>(target)?.focus();
  }, [asking]);
  const cancel = () => setAsking(false);
  const onDialogKey = (ev: KeyboardEvent) => {
    if (ev.key !== "Escape") return;
    ev.stopPropagation();
    cancel();
  };

  const confirm = async () => {
    setFailed(false);
    try {
      await remove.mutateAsync(evalCase.id);
    } catch {
      setFailed(true);
      cancel();
    }
  };

  return (
    <li ref={rowRef} style={{ padding: "12px 0", borderBottom: "1px solid var(--border)", listStyle: "none" }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <strong style={{ fontSize: 14 }}>{evalCase.name}</strong>
        <Badge>{t(`type.${e.type}`)}</Badge>
        <span className="mono" style={{ fontSize: 12 }}>
          {e.file} · {where}
        </span>
        {e.severity && <Badge>{e.severity}</Badge>}
        {e.category && <Badge>{e.category}</Badge>}
        <span style={{ marginLeft: "auto", display: "flex", gap: 6 }}>
          <Button kind="ghost" size="sm" onClick={() => onEdit(evalCase)}>
            {t("edit")}
          </Button>
          <Button kind="ghost" size="sm" icon="Trash" data-delete onClick={() => setAsking(true)}>
            {t("delete")}
          </Button>
        </span>
      </div>
      <div style={{ marginTop: 6 }}>
        <OutcomeText evalCase={evalCase} />
      </div>
      {failed && (
        <p role="alert" style={{ color: "var(--crit)", fontSize: 13 }}>
          {t("deleteFailed")}
        </p>
      )}
      {asking && (
        <div
          role="alertdialog"
          aria-label={t("confirmTitle", { name: evalCase.name })}
          onKeyDown={onDialogKey}
          style={{ marginTop: 8 }}
        >
          <div style={{ fontSize: 13, fontWeight: 600 }}>{t("confirmTitle", { name: evalCase.name })}</div>
          <div style={{ fontSize: 13, color: "var(--text-secondary)", marginBottom: 8 }}>{t("confirmBody")}</div>
          <div style={{ display: "flex", gap: 8 }}>
            <Button kind="danger" size="sm" onClick={confirm} disabled={remove.isPending}>
              {remove.isPending ? t("deleting") : t("confirmYes")}
            </Button>
            <Button kind="ghost" size="sm" data-keep onClick={cancel}>
              {t("confirmNo")}
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}
