import { formatMultiAgentCost } from "@/lib/utils/multiAgentEstimate";
import { useTranslations } from "next-intl";
import type { multiAgentEstimate } from "@/lib/utils/multiAgentEstimate";

interface EstimateProps { value: ReturnType<typeof multiAgentEstimate>; compact?: boolean }

export function Estimate({ value, compact = false }: EstimateProps) {
  const t = useTranslations("multiAgent");
  if (value.durationMs === null && value.costUsd === null) return <span>{t("noHistory")}</span>;
  if (value.missingDuration || value.missingCost) return <span>{t("partial", {
    duration: value.durationMs === null ? t("unknown") : t("time", { value: (value.durationMs / 1000).toFixed(1) }),
    cost: value.costUsd === null ? t("unknown") : t("cost", { value: formatMultiAgentCost(value.costUsd) }),
    timeMissing: value.missingDuration, costMissing: value.missingCost,
  })}</span>;
  return <span>{t(compact ? "agentEstimate" : "estimate", { duration: ((value.durationMs ?? 0) / 1000).toFixed(1), cost: formatMultiAgentCost(value.costUsd) })}</span>;
}
