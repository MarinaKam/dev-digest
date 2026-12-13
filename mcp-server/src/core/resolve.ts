import type { DevDigestApi } from './ports.js';

// DevDigest has no lookup by repo name, PR number or agent name, so each
// function lists and matches. Errors are returned (not thrown) as next-step texts.

export type ResolveError = { error: string };

export type ResolvedRepo = { repoId: string; fullName: string };
export type ResolvedPull = ResolvedRepo & { pullId: string };
export type ResolvedAgent = { agentId: string; name: string };

const MAX_OPEN_PRS_LISTED = 10;

export function isResolveError(value: object): value is ResolveError {
  return 'error' in value;
}

export async function resolveRepoId(
  api: DevDigestApi,
  repo: string,
): Promise<ResolvedRepo | ResolveError> {
  const wanted = repo.trim().toLowerCase();
  const repos = await api.listRepos();
  const matches = repos.filter((r) =>
    wanted.includes('/') ? r.full_name.toLowerCase() === wanted : r.name.toLowerCase() === wanted,
  );
  const [first] = matches;
  if (first && matches.length === 1) return { repoId: first.id, fullName: first.full_name };
  if (matches.length > 1) {
    const names = matches.map((r) => r.full_name).join(', ');
    return { error: `Repo name '${repo.trim()}' matches ${names}. Pass owner/name.` };
  }
  const available = repos.map((r) => r.full_name).join(', ') || 'none';
  return {
    error: `Repo '${repo.trim()}' not found. Available: ${available}. Pass owner/name if ambiguous.`,
  };
}

export async function resolvePullId(
  api: DevDigestApi,
  repo: string,
  pr: number,
): Promise<ResolvedPull | ResolveError> {
  const resolved = await resolveRepoId(api, repo);
  if (isResolveError(resolved)) return resolved;
  const pulls = await api.listPulls(resolved.repoId);
  const found = pulls.find((p) => p.number === pr && p.id);
  if (found?.id) return { ...resolved, pullId: found.id };
  const open = pulls
    .filter((p) => p.status !== 'closed' && p.status !== 'merged')
    .slice(0, MAX_OPEN_PRS_LISTED)
    .map((p) => `#${p.number}`)
    .join(', ');
  return { error: `PR #${pr} not found in ${resolved.fullName}. Open PRs: ${open || 'none'}.` };
}

export async function resolveAgent(
  api: DevDigestApi,
  agent: string,
): Promise<ResolvedAgent | ResolveError> {
  const wanted = agent.trim();
  const agents = await api.listAgents();
  const byId = agents.find((a) => a.id === wanted);
  if (byId) return { agentId: byId.id, name: byId.name };

  const matches = agents.filter((a) => a.name.trim().toLowerCase() === wanted.toLowerCase());
  const [first] = matches;
  if (first && matches.length === 1) return { agentId: first.id, name: first.name };
  if (matches.length > 1) {
    const ids = matches.map((a) => a.id).join(', ');
    return {
      error: `Agent name '${wanted}' matches ${matches.length} agents (${ids}). Pass the agent id from devdigest_list_agents.`,
    };
  }
  return {
    error: `Agent '${wanted}' not found. Call devdigest_list_agents to get valid agent ids.`,
  };
}
