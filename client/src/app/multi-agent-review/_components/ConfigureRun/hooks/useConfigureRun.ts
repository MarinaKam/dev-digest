import { useState } from "react";
import { useRepos } from "@/lib/hooks/repos";
import { usePulls } from "@/lib/hooks/pulls";
import { useMultiAgentSelection } from "@/lib/hooks/multiAgentReview";

export function useConfigureRun() {
  const repos = useRepos();
  const [repoId, setRepoId] = useState("");
  const [prId, setPrId] = useState("");
  const pulls = usePulls(repoId || null);
  const selection = useMultiAgentSelection(prId || null);
  const unavailable = !prId || !selection.ids.length || selection.pending || selection.loading || selection.error || pulls.isError;
  const chooseRepo = (id: string) => { setRepoId(id); setPrId(""); };
  return { repos, repoId, chooseRepo, prId, setPrId, pulls, selection, unavailable };
}
