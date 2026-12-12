"use client";

import { useTranslations } from "next-intl";
import { SectionLabel, Skeleton } from "@devdigest/ui";
import type { Risk } from "@devdigest/shared";
import { RiskItem } from "./RiskItem";
import { s } from "./styles";

interface RiskAreasProps {
  risks: Risk[];
  /** A generation is running: show placeholders instead of the old list. */
  loading?: boolean;
  onOpenFile: (file: string, line: number | null, severity?: Risk["severity"], end?: number | null) => boolean;
}

export function RiskAreas({ risks, loading = false, onOpenFile }: RiskAreasProps) {
  const t = useTranslations("brief");
  return (
    <section style={s.section} aria-busy={loading}>
      <SectionLabel icon="AlertTriangle">{t("riskAreas")}</SectionLabel>
      {loading ? (
        <div style={s.skeletons}>
          <Skeleton height={44} />
          <Skeleton height={44} />
        </div>
      ) : risks.length === 0 ? (
        <p style={s.empty}>{t("noRiskAreas")}</p>
      ) : (
        <ul style={s.list}>
          {risks.map((risk) => (
            <RiskItem key={`${risk.kind}:${risk.title}`} risk={risk} onOpenFile={onOpenFile} />
          ))}
        </ul>
      )}
    </section>
  );
}
