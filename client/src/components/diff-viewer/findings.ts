/* Inline-finding support for the DiffViewer (Files changed tab).
   Pure helpers + the API shape the viewer needs. The finding card itself is a
   route-private component, so it arrives as a slot (`Card`): components/ never
   imports from app/. */
import type { ComponentType } from "react";
import type { FindingActionKind, FindingRecord, Severity } from "@devdigest/shared";
import { lineKey } from "./comments";

/** Structural props of the card the app layer passes in (FindingCard fits). */
export interface DiffFindingCardProps {
  f: FindingRecord;
  defaultExpanded?: boolean;
  pending?: boolean;
  repoFullName?: string | null;
  headSha?: string | null;
  onAction?: (action: FindingActionKind) => void;
}

/** What the viewer needs to mark lines and render findings inline. */
export interface DiffFindingApi {
  /** Inline cards: the PR's current findings, by file path. */
  byPath: ReadonlyMap<string, FindingRecord[]>;
  /** Files that have findings (server `finding_lines`); drives the file dot. */
  flaggedPaths: ReadonlySet<string>;
  /** The shared hide/show toggle: hides cards, never bars, labels or dots. */
  show: boolean;
  pending: boolean;
  repoFullName?: string | null;
  headSha?: string | null;
  onAction: (findingId: string, action: FindingActionKind) => void;
  /** FindingCard, passed by DiffTab. */
  Card: ComponentType<DiffFindingCardProps>;
}

/** Message key (under `prReview.smartDiff`) of the label shown on the line. */
export const SEVERITY_LABEL_KEY = {
  CRITICAL: "blocker",
  WARNING: "warning",
  SUGGESTION: "suggestion",
} as const satisfies Record<Severity, string>;

const SEVERITY_RANK: Record<Severity, number> = { CRITICAL: 0, WARNING: 1, SUGGESTION: 2 };

/** Most severe first; the sort is stable, so equal severities keep their order. */
function bySeverity(a: FindingRecord, b: FindingRecord): number {
  return (SEVERITY_RANK[a.severity] ?? 9) - (SEVERITY_RANK[b.severity] ?? 9);
}

/** The key a finding is matched on: its start line on the new side. */
export function findingKey(f: FindingRecord): string {
  return lineKey("RIGHT", f.start_line) as string;
}

/**
 * Split findings into those that match a rendered line (keyed, most severe
 * first) and the ones whose line is not in the patch. Nothing is dropped.
 */
export function partitionFindings(
  findings: readonly FindingRecord[],
  renderedKeys: ReadonlySet<string>,
): { byKey: Map<string, FindingRecord[]>; unanchored: FindingRecord[] } {
  const byKey = new Map<string, FindingRecord[]>();
  const unanchored: FindingRecord[] = [];
  for (const f of [...findings].sort(bySeverity)) {
    const key = findingKey(f);
    if (renderedKeys.has(key)) {
      const list = byKey.get(key) ?? [];
      list.push(f);
      byKey.set(key, list);
    } else {
      unanchored.push(f);
    }
  }
  return { byKey, unanchored };
}

/** The most severe level among the findings (CRITICAL > WARNING > SUGGESTION). */
export function topSeverity(findings: readonly FindingRecord[]): Severity | null {
  let top: Severity | null = null;
  for (const f of findings) {
    if (top === null || SEVERITY_RANK[f.severity] < SEVERITY_RANK[top]) top = f.severity;
  }
  return top;
}
