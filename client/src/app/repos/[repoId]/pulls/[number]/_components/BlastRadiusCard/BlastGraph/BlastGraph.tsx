"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import type { BlastRadius } from "@devdigest/shared";
import { COLUMNS, LAYOUT, buildGraph, columnX, highlightFor } from "./helpers";
import { GraphNodeView } from "./GraphNodeView";
import { useGraphHover } from "./hooks/useGraphHover";
import { COLUMN_COLOR, DIM_OPACITY, emptyStyle, legendItemStyle, legendStyle, scrollStyle, svgStyle } from "./styles";

export interface BlastGraphProps {
  blast: BlastRadius;
  /** Fixed pixel height; by default the SVG scales to its width. */
  height?: number;
}

export function BlastGraph({ blast, height }: BlastGraphProps) {
  const t = useTranslations("blast");
  const graph = useMemo(() => buildGraph(blast), [blast]);
  const { hoveredId, handlersFor } = useGraphHover();
  const highlight = highlightFor(graph, hoveredId);

  return (
    <div>
      <div data-testid="blast-graph-scroll" style={scrollStyle}>
        <svg
        role="img"
        aria-label={t("graph.ariaLabel")}
        viewBox={`0 0 ${graph.width} ${graph.height}`}
        style={svgStyle}
        height={height}
      >
        {COLUMNS.map((column) => (
          <text
            key={column}
            x={columnX(column)}
            y={LAYOUT.headerH - 14}
            fill={COLUMN_COLOR[column]}
            fontSize={11}
            fontWeight={700}
            letterSpacing={0.5}
          >
            {t(`graph.column.${column === "symbol" ? "symbols" : `${column}s`}`, { count: graph.counts[column] }).toUpperCase()}
          </text>
        ))}
        {graph.edges.map((edge) => {
          const bright = highlight?.edges.has(edge.id) ?? false;
          const dimmed = highlight !== null && !bright;
          return (
            <path
              key={edge.id}
              d={edge.path}
              fill="none"
              stroke={bright ? "var(--accent)" : "var(--border-strong)"}
              strokeWidth={bright ? 2 : 1.25}
              opacity={dimmed ? DIM_OPACITY / 2 : 1}
              data-dimmed={dimmed ? "true" : undefined}
            />
          );
        })}
        {graph.nodes.map((node) => (
          <GraphNodeView
            key={node.id}
            node={node}
            dimmed={highlight !== null && !highlight.nodes.has(node.id)}
            {...handlersFor(node)}
          />
        ))}
      </svg>
      </div>
      {graph.counts.caller === 0 && <p style={emptyStyle}>{t("graph.empty")}</p>}
      <div style={legendStyle}>
        {COLUMNS.map((column) => (
          <span key={column} style={legendItemStyle}>
            <svg width={12} height={12} aria-hidden="true">
              <rect x={1} y={1} width={10} height={10} rx={3} fill="none" stroke={COLUMN_COLOR[column]} strokeWidth={2} />
            </svg>
            {t(`graph.legend.${column}`)}
          </span>
        ))}
      </div>
    </div>
  );
}
