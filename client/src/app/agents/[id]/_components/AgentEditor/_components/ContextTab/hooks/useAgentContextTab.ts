import { useState } from "react";
import { useActiveRepo } from "@/lib/repo-context";
import { useAgentContext, useProjectContext, useSetAgentContext } from "@/lib/hooks/context";
import {
  SOFT_CAP_TOKENS,
  buildDocRows,
  filterDocRows,
  moveAttached,
  reorderAttached,
  runTokenTotals,
  toggleAttached,
} from "@/lib/project-context";

/**
 * Data and edits of the agent's Context tab: the active repo's documents, the
 * agent's attachments, the filter, the preview, and the per-run totals. Every
 * change sends the whole new list (the last save wins, EC-13).
 */
export function useAgentContextTab(agentId: string) {
  const { activeRepo, ready } = useActiveRepo();
  const repoId = activeRepo?.id ?? null;
  const project = useProjectContext(repoId);
  const attachments = useAgentContext(agentId);
  const save = useSetAgentContext(agentId);
  const [query, setQuery] = useState("");
  const [previewPath, setPreviewPath] = useState<string | null>(null);

  const docs = project.data?.docs ?? [];
  const paths = attachments.data?.paths ?? [];
  const rows = buildDocRows(docs, paths);
  const totals = runTokenTotals(paths, attachments.data?.inherited ?? [], docs);

  const send = (next: string[]) => save.mutate({ paths: next });

  return {
    repoId,
    noRepo: ready && repoId == null,
    loading: !ready || project.isLoading || attachments.isLoading,
    saveFailed: save.isError,
    loadFailed: project.isError || attachments.isError,
    retry: () => {
      project.refetch();
      attachments.refetch();
    },
    refresh: () => {
      project.refetch();
    },
    docsCount: docs.length,
    attachedCount: paths.length,
    visible: filterDocRows(rows, query),
    isPathAttached: (path: string) => paths.includes(path),
    query,
    setQuery,
    previewPath,
    openPreview: setPreviewPath,
    closePreview: () => setPreviewPath(null),
    toggle: (path: string) => send(toggleAttached(paths, path)),
    move: (path: string, direction: -1 | 1) => send(moveAttached(paths, path, direction)),
    reorder: (from: string, to: string) => send(reorderAttached(paths, from, to)),
    totals,
    overCap: totals.total > SOFT_CAP_TOKENS,
  };
}
