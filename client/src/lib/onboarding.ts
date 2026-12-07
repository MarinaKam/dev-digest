/** Pure helpers of the Onboarding Tour page (spec 2026-12-06-onboarding-generator). */
import type {
  OnboardingDegradedReason,
  OnboardingPartialReason,
  OnboardingTour,
  OnboardingTourFile,
} from "@devdigest/shared";

const NO_COST = "—";

/** GitHub link to a file at the indexed commit; each path segment is URL-encoded (AC-24). */
export function githubBlobUrl(owner: string, name: string, sha: string, path: string): string {
  const segments = path.split("/").filter((s) => s.length > 0).map(encodeURIComponent);
  return `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/blob/${encodeURIComponent(sha)}/${segments.join("/")}`;
}

/** The number in "Generated from index of X files": `X of Y` when files were left out (AC-8). */
export function filesSubline(tour: Pick<OnboardingTour, "files_indexed" | "files_total">): string {
  const { files_indexed: indexed, files_total: total } = tour;
  return total > indexed ? `${indexed} of ${total}` : String(indexed);
}

/** True when the order comes from the import graph only: every listed file has hotness 0 (AC-12). */
export function allHotnessZero(files: readonly Pick<OnboardingTourFile, "hotness">[]): boolean {
  return files.length > 0 && files.every((f) => f.hotness === 0);
}

/** Message key (in the `onboardingTour` namespace) of the skeleton banner for a reason (AC-21). */
export function reasonMessageKey(reason: OnboardingDegradedReason): string {
  return `skeleton.reason.${reason}`;
}

/** Message key of the "Built from a partial index" reason (AC-19a). */
export function partialReasonMessageKey(code: OnboardingPartialReason): string {
  return `partial.reason.${code}`;
}

/**
 * Cost of a generation for display: null → "—", 0 → "$0.00", below $1 at
 * least 3 decimals and 2 significant digits ("$0.004"), from $1 two decimals.
 */
export function formatCost(usd: number | null | undefined): string {
  if (usd == null || !Number.isFinite(usd) || usd < 0) return NO_COST;
  if (usd === 0 || usd >= 1) return `$${usd.toFixed(2)}`;
  const leadingZeros = -Math.floor(Math.log10(usd)) - 1;
  const fixed = usd.toFixed(Math.max(3, leadingZeros + 2));
  if (Number(fixed) >= 1) return `$${Number(fixed).toFixed(2)}`;
  const [whole, fraction = ""] = fixed.split(".");
  return `$${whole}.${fraction.replace(/0+$/, "").padEnd(3, "0")}`;
}
