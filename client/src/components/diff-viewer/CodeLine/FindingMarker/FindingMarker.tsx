/* FindingMarker — the severity icon + label at the right of a line that has a finding. */
"use client";

import { useTranslations } from "next-intl";
import { Icon, SEV } from "@devdigest/ui";
import type { Severity } from "@devdigest/shared";
import { SEVERITY_LABEL_KEY } from "../../findings";
import { labelFor } from "./styles";

interface FindingMarkerProps {
  severity: Severity;
}

export function FindingMarker({ severity }: FindingMarkerProps) {
  const t = useTranslations("prReview");
  const sev = SEV[severity];
  const SevIcon = Icon[sev.icon];
  return (
    <span style={labelFor(sev.c)}>
      <SevIcon size={11} />
      {t(`smartDiff.${SEVERITY_LABEL_KEY[severity]}`)}
    </span>
  );
}
