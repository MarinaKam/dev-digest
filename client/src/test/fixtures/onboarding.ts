/**
 * Test fixtures for the Onboarding Tour DTOs, each parsed with its shared Zod
 * contract (a field the API does not send throws when the fixture is built).
 */
import {
  ONBOARDING_SECTION_ORDER,
  OnboardingTour,
  OnboardingView,
  type OnboardingDegradedReason,
  type OnboardingPartialReason,
  type OnboardingTourSection,
} from "@devdigest/shared";

export const ONBOARDING_REPO_ID = "6f1c2f0e-4b7a-4e7e-9a55-0d3f6a1b2c3d";
export const ONBOARDING_SHA = "abc123def456";

const FILES = [
  { path: "src/app/main.ts", why: "Entry point that wires the app.", rank: 0.42, percentile: 99, hotness: 0 },
  { path: "src/lib/db client.ts", why: "Shared database access.", rank: 0.31, percentile: 95, hotness: 0 },
  { path: "src/routes/pulls.ts", why: "Pull request routes.", rank: 0.2, percentile: 90, hotness: 0 },
];

function section(kind: OnboardingTourSection["kind"], overrides: Partial<OnboardingTourSection> = {}) {
  return {
    kind,
    title: kind,
    body: "",
    diagram: null,
    files: [],
    steps: [],
    tasks: [],
    facts: [],
    ...overrides,
  };
}

function narrativeSections(): OnboardingTourSection[] {
  return ONBOARDING_SECTION_ORDER.map((kind) => {
    switch (kind) {
      case "architecture_overview":
        return section(kind, {
          body: "A Fastify API over Postgres.",
          diagram: "graph TD\n  A[API] --> B[(DB)]",
          facts: [
            { label: "languages", value: "TypeScript" },
            { label: "manifests", value: "package.json" },
            { label: "dependencies", value: "fastify, drizzle-orm" },
            { label: "folders", value: "src, test" },
          ],
        });
      case "critical_paths":
        return section(kind, { files: FILES.slice(0, 2) });
      case "how_to_run":
        return section(kind, {
          steps: [
            { command: "pnpm install", note: "Install dependencies." },
            { command: "pnpm dev", note: null },
          ],
        });
      case "guided_reading":
        return section(kind, { files: FILES });
      default:
        return section(kind, {
          tasks: [{ title: "Add a health check", scope: "src/routes", complexity: "Low" }],
        });
    }
  });
}

/** Deterministic content only: no model text, no tasks. */
function skeletonSections(): OnboardingTourSection[] {
  return narrativeSections().map((s) => ({
    ...s,
    body: "",
    diagram: null,
    tasks: [],
    files: s.files.map((f) => ({ ...f, why: null })),
    steps: s.steps.map((st) => ({ ...st, note: null })),
  }));
}

export function makeOnboardingTour(overrides: Partial<OnboardingTour> = {}): OnboardingTour {
  return OnboardingTour.strict().parse({
    repo_id: ONBOARDING_REPO_ID,
    index_sha: ONBOARDING_SHA,
    generated_at: "2026-12-06T10:00:00.000Z",
    outcome: "narrative",
    degraded_reason: null,
    index_status: "full",
    index_partial_reason: null,
    files_indexed: 120,
    files_total: 120,
    model: "openai/gpt-4.1-mini",
    llm_calls: 1,
    tokens_in: 4800,
    tokens_out: 900,
    cost_usd: 0.004,
    sections: narrativeSections(),
    ...overrides,
  });
}

/** A skeleton made for one reason; `llm_unavailable` and the index reasons made no model call. */
export function makeSkeletonTour(
  reason: OnboardingDegradedReason,
  overrides: Partial<OnboardingTour> = {},
): OnboardingTour {
  const calledModel = reason === "llm_failed" || reason === "llm_timeout" || reason === "llm_invalid_output";
  const indexStatus = reason === "index_not_full" ? "degraded" : reason === "no_rank" ? "partial" : "full";
  return makeOnboardingTour({
    outcome: "skeleton",
    degraded_reason: reason,
    index_status: indexStatus,
    llm_calls: calledModel ? 1 : 0,
    model: calledModel ? "openai/gpt-4.1-mini" : null,
    tokens_in: null,
    tokens_out: null,
    cost_usd: null,
    sections: skeletonSections(),
    ...overrides,
  });
}

/** A narrative built from a partial index. */
export function makePartialTour(reason: OnboardingPartialReason = "parse_errors"): OnboardingTour {
  return makeOnboardingTour({ index_status: "partial", index_partial_reason: reason });
}

/** The index skipped files: the subline reads "X of Y". */
export function makeBoundedTour(): OnboardingTour {
  return makeOnboardingTour({ files_indexed: 5000, files_total: 12450 });
}

/** A tour with some file hotness above 0 (no "import graph only" note). */
export function makeHotTour(): OnboardingTour {
  const tour = makeOnboardingTour();
  return makeOnboardingTour({
    sections: tour.sections.map((s) =>
      s.kind === "guided_reading" ? { ...s, files: s.files.map((f) => ({ ...f, hotness: 0.5 })) } : s,
    ),
  });
}

export function makeOnboardingView(overrides: Partial<OnboardingView> = {}): OnboardingView {
  return OnboardingView.strict().parse({
    state: "ready",
    tour: makeOnboardingTour(),
    stale: false,
    error: null,
    ...overrides,
  });
}

export const makeStaleView = () => makeOnboardingView({ stale: true });
export const makeGeneratingView = () => makeOnboardingView({ state: "generating", tour: null });
export const makeUnavailableView = () => makeOnboardingView({ state: "unavailable", tour: null });
export const makeNoTourView = () => makeOnboardingView({ state: "none", tour: null });
export const makeFailedView = () =>
  makeOnboardingView({ state: "failed", tour: null, error: "Generation failed" });
