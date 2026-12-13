"use client";

import { useState } from "react";
import { useActiveRepo } from "@/lib/repo-context";
import { useProjectContext, useSetSkillContext, useSkillContext } from "@/lib/hooks/context";
import {
  buildDocRows,
  filterDocRows,
  moveAttached,
  reorderAttached,
  toggleAttached,
} from "@/lib/project-context";
import { attachedTokens } from "../helpers";

/** State and actions of a skill's Context tab. */
export function useSkillContextTab(skillId: string) {
  const { activeRepo, ready } = useActiveRepo();
  const repoId = activeRepo?.id ?? null;
  const list = useProjectContext(repoId);
  const attachments = useSkillContext(skillId);
  const save = useSetSkillContext(skillId);
  const [query, setQuery] = useState("");
  const [previewPath, setPreviewPath] = useState<string | null>(null);

  const paths = attachments.data?.paths ?? [];
  const docs = list.data?.docs ?? [];
  const rows = buildDocRows(docs, paths);
  const apply = (next: string[]) => save.mutate({ paths: next });

  return {
    repoId,
    paths,
    rows,
    visibleRows: filterDocRows(rows, query),
    tokens: attachedTokens(docs, paths),
    query,
    setQuery,
    previewPath,
    setPreviewPath,
    saveFailed: save.isError,
    loading: !ready || attachments.isLoading || (!!repoId && list.isLoading),
    error: attachments.isError || list.isError,
    refetch: () => {
      attachments.refetch();
      if (repoId) list.refetch();
    },
    onToggle: (path: string) => apply(toggleAttached(paths, path)),
    onMove: (path: string, direction: -1 | 1) => apply(moveAttached(paths, path, direction)),
    onReorder: (from: string, to: string) => apply(reorderAttached(paths, from, to)),
  };
}
