/* CaseSummary — what the case asserts, the draft notes, and the known severity and category. */
"use client";

import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import type { EvalCaseInput } from "@devdigest/shared";
import type { CaseForm } from "../case-form";

interface CaseSummaryProps {
  draft: boolean;
  form: CaseForm;
  file: string;
  base: EvalCaseInput | null;
}

export function CaseSummary({ draft, form, file, base }: CaseSummaryProps) {
  const t = useTranslations("evalCase.editor");
  const sha = base?.input_meta.head_sha?.slice(0, 7);
  const exp = base?.expectation;
  const whole = form.type === "must_not_flag" && form.wholeFile;
  const location = whole
    ? t("wholeFile", { file: file || "…" })
    : file
      ? t("lines", { file, start: form.start || "?", end: form.end || "?" })
      : t("noLocation");
  return (
    <>
      {draft && (
        <p style={{ fontSize: 13, color: "var(--text-secondary)", marginBottom: 12 }}>
          {sha ? `${t("draftCommit", { sha })} ` : ""}
          {t("draftOlder")}
        </p>
      )}
      {draft && form.type === "must_not_flag" && (
        <p role="note" style={{ fontSize: 13, color: "var(--warn)", marginBottom: 12 }}>
          {t("silentNote")}
        </p>
      )}
      <p style={{ fontSize: 14, fontWeight: 600, marginBottom: 12 }}>
        {t(form.type === "must_find" ? "statementFind" : "statementSilent", { location })}
      </p>
      {(exp?.severity || exp?.category) && (
        <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
          {exp.severity && <Badge>{t("knownSeverity", { severity: exp.severity })}</Badge>}
          {exp.category && <Badge>{t("knownCategory", { category: exp.category })}</Badge>}
        </div>
      )}
    </>
  );
}
