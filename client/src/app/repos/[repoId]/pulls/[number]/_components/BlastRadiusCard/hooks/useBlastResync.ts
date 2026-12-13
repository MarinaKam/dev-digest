"use client";

import { useEffect, useState } from "react";
import { useRefreshBlast } from "@/lib/hooks/blast";
import { useRepoIntelStatus, useResyncRepoIntel } from "@/lib/hooks/repo-intel";
import { RESYNC_POLL_TIMEOUT_MS } from "../constants";

interface Baseline {
  updatedAt: string | undefined;
  sha: string | undefined;
}

/**
 * Re-sync the repo index, then re-read the blast radius once the index moved
 * (`updatedAt` or `lastIndexedSha` differs from the start) or the timeout passes.
 */
export function useBlastResync(repoId: string, prId: string) {
  const resyncMutation = useResyncRepoIntel(repoId);
  const [baseline, setBaseline] = useState<Baseline | null>(null);
  const status = useRepoIntelStatus(repoId, baseline !== null);
  const refreshBlast = useRefreshBlast(prId);

  const updatedAt = status.data?.updatedAt;
  const sha = status.data?.lastIndexedSha;
  const moved =
    baseline !== null && status.data !== undefined && (updatedAt !== baseline.updatedAt || sha !== baseline.sha);

  useEffect(() => {
    if (!baseline) return;
    const finish = () => {
      refreshBlast();
      setBaseline(null);
    };
    if (moved) {
      finish();
      return;
    }
    const timer = setTimeout(finish, RESYNC_POLL_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [baseline, moved, refreshBlast]);

  const resync = () => resyncMutation.mutate(undefined, { onSuccess: () => setBaseline({ updatedAt, sha }) });

  return { resync, resyncing: resyncMutation.isPending || baseline !== null };
}
