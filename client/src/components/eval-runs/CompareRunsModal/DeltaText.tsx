import { useTranslations } from "next-intl";
import { formatCost } from "@/lib/onboarding";
import type { Delta, DeltaUnit, Direction } from "./delta";

export interface DeltaTextProps {
  delta: Delta;
  unit: DeltaUnit;
  direction: Direction;
}

/** A change is an arrow, a sign and a number, so colour is never the only signal (AC-42). */
export function DeltaText({ delta, unit, direction }: DeltaTextProps) {
  const t = useTranslations("eval.metrics.delta");
  if (delta.kind === "missing" || delta.kind === "none") return <span>{t(delta.kind)}</span>;
  const value =
    unit === "points" ? t("points", { n: delta.amount }) : unit === "cost" ? formatCost(delta.amount) : String(delta.amount);
  const better = (direction === "higherBetter") === (delta.kind === "up");
  const color = direction === "neutral" ? undefined : better ? "var(--ok)" : "var(--crit)";
  return (
    <span role="img" style={{ color }} aria-label={t(delta.kind === "up" ? "upLabel" : "downLabel", { value })}>
      {t(delta.kind, { value })}
    </span>
  );
}
