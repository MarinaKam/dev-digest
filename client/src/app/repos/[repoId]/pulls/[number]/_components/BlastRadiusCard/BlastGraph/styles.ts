import type { GraphColumn } from "./helpers";

/** Stroke colour per column: symbols purple-accent, callers grey, endpoints green, crons amber. */
export const COLUMN_COLOR: Record<GraphColumn, string> = {
  symbol: "var(--accent)",
  caller: "var(--text-secondary)",
  endpoint: "var(--ok)",
  cron: "var(--warn)",
};

export const DIM_OPACITY = 0.25;

/** Own horizontal scroll: the card body clips overflow, the modal is wide enough to need none. */
export const scrollStyle = { overflowX: "auto", scrollbarWidth: "thin" } as const;

export const svgStyle = { display: "block", width: "100%", minWidth: 900 } as const;

export const emptyStyle = { padding: 24, color: "var(--text-secondary)", fontSize: 13 } as const;

export const legendStyle = {
  display: "flex",
  gap: 16,
  flexWrap: "wrap",
  padding: "8px 16px 12px",
  fontSize: 12,
  color: "var(--text-secondary)",
} as const;

export const legendItemStyle = { display: "inline-flex", alignItems: "center", gap: 6 } as const;
