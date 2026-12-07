"use client";

import { useTranslations } from "next-intl";
import type { BriefMissing } from "@devdigest/shared";

interface BriefMissingInputsProps {
  missing: BriefMissing[];
}

/** Message key under `brief.missing` for a contract value (`linked_issue` → `linkedIssue`). */
const MISSING_KEY: Record<BriefMissing, string> = {
  intent: "intent",
  blast: "blast",
  specs: "specs",
  linked_issue: "linkedIssue",
};

/** One line per input the brief was generated without. */
export function BriefMissingInputs({ missing }: BriefMissingInputsProps) {
  const t = useTranslations("brief");
  if (missing.length === 0) return null;
  return (
    <ul style={{ listStyle: "none", margin: "14px 0 0", padding: 0, fontSize: 12, color: "var(--text-muted)" }}>
      {missing.map((input) => (
        <li key={input}>{t(`missing.${MISSING_KEY[input]}`)}</li>
      ))}
    </ul>
  );
}
