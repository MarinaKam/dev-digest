/* useProjectContextPage — everything ProjectContextView shows: the repo, the
   document list, the selected document (`?doc=`) and the local path filter. */
"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import type { ProjectContextList } from "@devdigest/shared";
import { useProjectContext } from "@/lib/hooks/context";
import { useRepos } from "@/lib/hooks/repos";
import { useQueryParams } from "@/lib/query-params";
import { useRepoNotFound } from "@/lib/repo-context";
import { filterDocs } from "../helpers";

const DOC_PARAM = "doc";

export function useProjectContextPage() {
  const { repoId } = useParams<{ repoId: string }>();
  const params = useQueryParams();
  const repoNotFound = useRepoNotFound(repoId);
  const { data: repos } = useRepos();
  const context = useProjectContext(repoId);
  // The text filter is typed, not linked to: it stays local to the screen.
  const [query, setQuery] = useState("");

  const list: ProjectContextList | undefined = context.data;
  const docs = list?.docs ?? [];
  // The first document is selected on load; a `?doc=` that names no listed
  // document (gone after a Re-analyze) falls back to it too.
  const requested = params.get(DOC_PARAM);
  const selected = docs.find((doc) => doc.path === requested) ?? docs[0] ?? null;

  return {
    repoId,
    repoFullName: repos?.find((repo) => repo.id === repoId)?.full_name ?? null,
    repoNotFound,
    list,
    loading: context.isLoading,
    error: context.isError,
    reload: () => void context.refetch(),
    refreshing: context.isFetching,
    loadedAt: context.dataUpdatedAt,
    visibleDocs: filterDocs(docs, query),
    selectedPath: selected?.path ?? null,
    query,
    onQuery: setQuery,
    onSelect: (path: string) => params.set(DOC_PARAM, path),
  };
}
