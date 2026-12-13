import { useState } from "react";
import type { ConventionStatus, Skill } from "@devdigest/shared";
import { isRunInFlight, useConventions, useExtractConventions, useUpdateConvention } from "@/lib/hooks/conventions";
import { useActiveRepo } from "@/lib/repo-context";

/**
 * State of the Conventions page for the active repo: the candidate list, the
 * extraction run, the per-candidate updates and the "create skill" flow.
 */
export function useConventionsPage() {
  const { activeRepo, reposLoaded } = useActiveRepo();
  const repoId = activeRepo?.id ?? "";
  const { data, isLoading, error, refetch } = useConventions(activeRepo?.id);
  const extract = useExtractConventions();
  const update = useUpdateConvention();
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<Skill | null>(null);

  const candidates = data?.candidates ?? [];
  // A run in flight, started here or in another tab (the server reports it; the list polls).
  const running = data?.running ?? null;

  const run = () => {
    setCreated(null);
    extract.mutate({ repoId });
  };
  const setStatus = (id: string, status: ConventionStatus) => update.mutate({ repoId, id, patch: { status } });
  const setRule = (id: string, rule: string) => update.mutate({ repoId, id, patch: { rule } });
  const setAll = (from: ConventionStatus, to: ConventionStatus) => {
    for (const c of candidates.filter((x) => x.status === from)) setStatus(c.id, to);
  };

  return {
    activeRepo,
    reposLoaded,
    isLoading,
    loadError: error,
    reload: () => refetch(),
    candidates,
    lastScan: data?.last_scan ?? null,
    running,
    accepted: candidates.filter((c) => c.accepted),
    pendingCount: candidates.filter((c) => c.status === "pending").length,
    // A rejected candidate stays on the page, marked, but does not count.
    decidableCount: candidates.filter((c) => c.status !== "rejected").length,
    scanning: extract.isPending || running !== null,
    // "Already running" is not a failure: the run in flight is shown instead.
    failure: extract.error && !isRunInFlight(extract.error) ? extract.error : null,
    busyId: update.isPending ? update.variables?.id : undefined,
    creating,
    created,
    setCreating,
    setCreated,
    run,
    setStatus,
    setRule,
    setAll,
  };
}
