import type { MultiAgentEstimate } from "@devdigest/shared";

export function multiAgentEstimate(ids: string[], estimates: MultiAgentEstimate[]) {
  const selected = ids.map((id) => estimates.find((estimate) => estimate.agent_id === id));
  const durations = selected.map((estimate) => estimate?.est_duration_ms).filter((n): n is number => n != null);
  const costs = selected.map((estimate) => estimate?.est_cost_usd).filter((n): n is number => n != null);
  return {
    durationMs: durations.length ? Math.max(...durations) : null,
    costUsd: costs.length ? costs.reduce((sum, n) => sum + n, 0) : null,
    missingDuration: ids.length - durations.length,
    missingCost: ids.length - costs.length,
  };
}

const NO_COST = "—";
/** Costs below $1 keep at least this many significant digits… */
const COST_SIGNIFICANT_DIGITS = 3;
/** …and at least this many decimals. */
const COST_MIN_DECIMALS = 3;
/** Decimals for $1 and above, and for an exact zero. */
const COST_WHOLE_DECIMALS = 2;

/**
 * Run cost in USD for display. `null`/`undefined` (no cost data) → "—";
 * `0` (free model) → "$0.00". Below $1 the value is rounded to 3 significant
 * digits and keeps at least 3 decimals, so a tiny cost never collapses to
 * zero: 0.0004 → "$0.0004", 0.014 → "$0.014", 0.01234 → "$0.0123".
 */
export function formatMultiAgentCost(usd: number | null | undefined): string {
  if (usd == null || !Number.isFinite(usd) || usd < 0) return NO_COST;
  if (usd === 0 || usd >= 1) return `$${usd.toFixed(COST_WHOLE_DECIMALS)}`;

  // Decimals needed to show COST_SIGNIFICANT_DIGITS digits of a value below 1.
  const leadingZeros = -Math.floor(Math.log10(usd)) - 1;
  const decimals = Math.max(COST_MIN_DECIMALS, leadingZeros + COST_SIGNIFICANT_DIGITS);
  const fixed = usd.toFixed(decimals);
  // Rounding can carry a value like 0.9996 up to 1.
  if (Number(fixed) >= 1) return `$${Number(fixed).toFixed(COST_WHOLE_DECIMALS)}`;

  const [whole, fraction = ""] = fixed.split(".");
  const trimmed = fraction.replace(/0+$/, "").padEnd(COST_MIN_DECIMALS, "0");
  return `$${whole}.${trimmed}`;
}

