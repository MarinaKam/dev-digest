import type { BlastRadius } from "@devdigest/shared";

export interface BlastStats {
  symbols: number;
  callers: number;
  endpoints: number;
  crons: number;
}

/** Chip numbers: downstream groups, sum of callers, distinct endpoints, distinct crons. */
export function blastStats(blast: Pick<BlastRadius, "downstream">): BlastStats {
  const endpoints = new Set<string>();
  const crons = new Set<string>();
  let callers = 0;
  for (const group of blast.downstream) {
    callers += group.callers.length;
    for (const e of group.endpoints_affected) endpoints.add(e);
    for (const c of group.crons_affected) crons.add(c);
    for (const caller of group.callers) {
      for (const e of caller.endpoints) endpoints.add(e);
      for (const c of caller.crons) crons.add(c);
    }
  }
  return { symbols: blast.downstream.length, callers, endpoints: endpoints.size, crons: crons.size };
}
