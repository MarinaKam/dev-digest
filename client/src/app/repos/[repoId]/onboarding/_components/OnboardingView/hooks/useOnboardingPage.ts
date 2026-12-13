/* useOnboardingPage — everything OnboardingView shows: the repo, the tour view
   and the generate action. */
"use client";

import { useParams } from "next/navigation";
import { isOnboardingRunning, useGenerateOnboarding, useOnboarding } from "@/lib/hooks/onboarding";
import { useRepos } from "@/lib/hooks/repos";
import { useRepoNotFound } from "@/lib/repo-context";

export function useOnboardingPage() {
  const { repoId } = useParams<{ repoId: string }>();
  const repoNotFound = useRepoNotFound(repoId);
  const { data: repos } = useRepos();
  const query = useOnboarding(repoId);
  const generate = useGenerateOnboarding();

  const view = query.data;
  const generating = view?.state === "generating" || generate.isPending;
  // A refused start because one already runs is not an error: the poll shows it.
  const startFailed = generate.isError && !isOnboardingRunning(generate.error);

  return {
    repoId,
    repoFullName: repos?.find((repo) => repo.id === repoId)?.full_name ?? null,
    repoNotFound,
    view,
    loading: query.isLoading,
    // A failed re-read keeps the last view in `data`; the error wins over it.
    error: query.isError,
    reload: () => void query.refetch(),
    generating,
    startFailed,
    generate: () => generate.mutate(repoId),
  };
}
