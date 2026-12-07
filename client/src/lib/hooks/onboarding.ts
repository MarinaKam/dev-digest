/* hooks/onboarding.ts — React Query hooks for the Onboarding Tour page:
   GET /repos/:id/onboarding, POST /repos/:id/onboarding/generate (202, background job). */
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { OnboardingGenerateAccepted, OnboardingView } from "@devdigest/shared";
import { ApiError, api } from "@/lib/api";

export const onboardingKeys = {
  view: (repoId: string | null | undefined) => ["onboarding", repoId],
} as const;

/** How often the view is polled while a generation runs. */
export const ONBOARDING_POLL_MS = 2_000;

/** Poll only while the server says a generation is running. */
export function onboardingPollInterval(view: OnboardingView | undefined): number | false {
  return view?.state === "generating" ? ONBOARDING_POLL_MS : false;
}

export function useOnboarding(repoId: string | null | undefined) {
  return useQuery({
    queryKey: onboardingKeys.view(repoId),
    queryFn: () => api.get<OnboardingView>(`/repos/${repoId}/onboarding`),
    enabled: !!repoId,
    refetchInterval: (query) => onboardingPollInterval(query.state.data),
  });
}

/** The server refused a generation because one is already running for the repo. */
export function isOnboardingRunning(error: unknown): boolean {
  return error instanceof ApiError && error.code === "onboarding_running";
}

/** Start one generation. The page shows "Generating…" at once and polls until it ends. */
export function useGenerateOnboarding() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (repoId: string) =>
      api.post<OnboardingGenerateAccepted>(`/repos/${repoId}/onboarding/generate`),
    onSuccess: (_accepted, repoId) =>
      qc.setQueryData<OnboardingView>(onboardingKeys.view(repoId), (view) => ({
        tour: view?.tour ?? null,
        stale: view?.stale ?? false,
        state: "generating",
        error: null,
      })),
    // 409: another tab started one, or the repo became unavailable: show the server's state.
    onError: (error, repoId) => {
      if (error instanceof ApiError && error.status === 409) {
        qc.invalidateQueries({ queryKey: onboardingKeys.view(repoId) });
      }
    },
    // The page words the refusal itself.
    meta: { toastErrors: false },
  });
}
