/* UnanchoredFindings — footer list for findings whose line is not in this
   file's patch, so they are never dropped. */
"use client";

import { useTranslations } from "next-intl";
import type { FindingRecord } from "@devdigest/shared";
import type { DiffFindingApi } from "../findings";
import { cs } from "../styles";

interface UnanchoredFindingsProps {
  findings: FindingRecord[];
  api: DiffFindingApi;
}

export function UnanchoredFindings({ findings, api }: UnanchoredFindingsProps) {
  const t = useTranslations("prReview");
  if (findings.length === 0) return null;
  return (
    <section aria-label={t("smartDiff.unanchoredTitle")} style={cs.outdatedWrap}>
      <span style={cs.outdatedTitle}>{t("smartDiff.unanchoredTitle")}</span>
      {findings.map((f) => (
        <api.Card
          key={f.id}
          f={f}
          defaultExpanded
          pending={api.pending}
          repoFullName={api.repoFullName}
          headSha={api.headSha}
          onAction={(action) => api.onAction(f.id, action)}
        />
      ))}
    </section>
  );
}
