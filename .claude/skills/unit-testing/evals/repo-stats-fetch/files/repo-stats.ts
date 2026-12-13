import { median } from './median';

interface Pull {
  state: 'open' | 'closed';
  additions: number;
  deletions: number;
}

export interface RepoStats {
  open: number;
  closed: number;
  medianSize: number;
}

export async function fetchRepoStats(baseUrl: string, repo: string): Promise<RepoStats> {
  const response = await fetch(`${baseUrl}/repos/${encodeURIComponent(repo)}/pulls`);
  if (!response.ok) {
    throw new Error(`Failed to load pulls for ${repo}: ${response.status}`);
  }
  const pulls = (await response.json()) as Pull[];
  return {
    open: pulls.filter((pull) => pull.state === 'open').length,
    closed: pulls.filter((pull) => pull.state === 'closed').length,
    medianSize: median(pulls.map((pull) => pull.additions + pull.deletions)),
  };
}
