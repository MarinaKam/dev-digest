/* Pure graph model for the blast radius view: nodes, edges, column layout,
   bezier paths and the hover highlight. No React, no DOM. */
import type { BlastRadius } from "@devdigest/shared";

export type GraphColumn = "symbol" | "caller" | "endpoint" | "cron";

export const COLUMNS: readonly GraphColumn[] = ["symbol", "caller", "endpoint", "cron"];

export interface GraphNode {
  id: string;
  column: GraphColumn;
  /** Main text: `name()`, caller name, endpoint label or cron expression. */
  label: string;
  /** Second line: `basename:line` for a caller. */
  sub: string | null;
  /** Native tooltip text. */
  tooltip: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface GraphEdge {
  id: string;
  from: string;
  to: string;
  /** SVG cubic bezier path. */
  path: string;
}

export interface Graph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  width: number;
  height: number;
  /** Node count per column, for the headers. */
  counts: Record<GraphColumn, number>;
}

export interface Highlight {
  nodes: ReadonlySet<string>;
  edges: ReadonlySet<string>;
}

export const LAYOUT = {
  padX: 16,
  headerH: 36,
  nodeW: 190,
  nodeH: 44,
  colGap: 80,
  rowGap: 14,
  padBottom: 16,
} as const;

export function columnX(column: GraphColumn): number {
  return LAYOUT.padX + COLUMNS.indexOf(column) * (LAYOUT.nodeW + LAYOUT.colGap);
}

export function basename(file: string): string {
  return file.slice(file.lastIndexOf("/") + 1);
}

/** Cubic bezier from the right edge of `a` to the left edge of `b`. */
export function bezier(a: GraphNode, b: GraphNode): string {
  const x1 = a.x + a.width;
  const y1 = a.y + a.height / 2;
  const x2 = b.x;
  const y2 = b.y + b.height / 2;
  const dx = (x2 - x1) / 2;
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
}

interface Draft {
  id: string;
  column: GraphColumn;
  label: string;
  sub: string | null;
  tooltip: string;
}

export function buildGraph(blast: BlastRadius): Graph {
  const drafts = new Map<string, Draft>();
  const links = new Map<string, [string, string]>();
  const addNode = (d: Draft) => {
    if (!drafts.has(d.id)) drafts.set(d.id, d);
  };
  const link = (from: string, to: string) => links.set(`${from}->${to}`, [from, to]);

  for (const s of blast.changed_symbols) {
    addNode({
      id: `sym:${s.name}`,
      column: "symbol",
      label: `${s.name}()`,
      sub: null,
      tooltip: `${s.name} (${s.kind}) — ${s.file}`,
    });
  }
  for (const group of blast.downstream) {
    const symId = `sym:${group.symbol}`;
    for (const c of group.callers) {
      const callId = `call:${c.file}:${c.line}:${c.name}`;
      addNode({
        id: callId,
        column: "caller",
        label: c.name,
        sub: `${basename(c.file)}:${c.line}`,
        tooltip: `${c.name} — ${c.file}:${c.line}`,
      });
      link(symId, callId);
      for (const ep of c.endpoints) {
        addNode({ id: `ep:${ep}`, column: "endpoint", label: ep, sub: null, tooltip: ep });
        link(callId, `ep:${ep}`);
      }
      for (const cron of c.crons) {
        addNode({ id: `cron:${cron}`, column: "cron", label: cron, sub: null, tooltip: cron });
        link(callId, `cron:${cron}`);
      }
    }
  }

  const counts: Record<GraphColumn, number> = { symbol: 0, caller: 0, endpoint: 0, cron: 0 };
  const byId = new Map<string, GraphNode>();
  for (const d of drafts.values()) {
    const row = counts[d.column]++;
    byId.set(d.id, {
      ...d,
      x: columnX(d.column),
      y: LAYOUT.headerH + row * (LAYOUT.nodeH + LAYOUT.rowGap),
      width: LAYOUT.nodeW,
      height: LAYOUT.nodeH,
    });
  }

  const edges: GraphEdge[] = [];
  for (const [id, [from, to]] of links) {
    const a = byId.get(from);
    const b = byId.get(to);
    // A symbol the downstream names but changed_symbols lacks has no node: skip its edges.
    if (a && b) edges.push({ id, from, to, path: bezier(a, b) });
  }

  const rows = Math.max(...Object.values(counts), 1);
  return {
    nodes: [...byId.values()],
    edges,
    counts,
    width: columnX("cron") + LAYOUT.nodeW + LAYOUT.padX,
    height: LAYOUT.headerH + rows * (LAYOUT.nodeH + LAYOUT.rowGap) - LAYOUT.rowGap + LAYOUT.padBottom,
  };
}

/**
 * The nodes and edges that stay bright while `hoveredId` is hovered. A symbol
 * lights its downstream, an endpoint or cron its upstream. A caller (or an
 * unknown id, or nothing) dims nothing: the result is null.
 */
export function highlightFor(graph: Graph, hoveredId: string | null): Highlight | null {
  const node = graph.nodes.find((n) => n.id === hoveredId);
  if (!node || node.column === "caller") return null;
  const downstream = node.column === "symbol";
  const nodes = new Set<string>([node.id]);
  const edges = new Set<string>();
  const queue = [node.id];
  for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
    for (const { edge, next } of neighbours(graph.edges, id, downstream)) {
      edges.add(edge.id);
      if (!nodes.has(next)) {
        nodes.add(next);
        queue.push(next);
      }
    }
  }
  return { nodes, edges };
}

/** Edges leaving (downstream) or entering (upstream) `id`, with the node at the other end. */
function neighbours(edges: GraphEdge[], id: string, downstream: boolean) {
  const out: { edge: GraphEdge; next: string }[] = [];
  for (const edge of edges) {
    if (downstream && edge.from === id) out.push({ edge, next: edge.to });
    if (!downstream && edge.to === id) out.push({ edge, next: edge.from });
  }
  return out;
}
