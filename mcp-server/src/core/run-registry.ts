// No API route maps a run id back to its PR, so runs started by this process are
// remembered here (process lifetime only). It lets devdigest_get_findings accept a
// bare run_id after a devdigest_run_agent_on_pr call that timed out.

export type RunEntry = { repoId: string; pullId: string; fullName: string };

const runs = new Map<string, RunEntry>();

export function rememberRun(runId: string, entry: RunEntry): void {
  runs.set(runId, entry);
}

export function lookupRun(runId: string): RunEntry | undefined {
  return runs.get(runId);
}
