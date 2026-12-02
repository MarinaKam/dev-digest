import type { MouseEventHandler } from "react";
import type { GraphNode } from "./helpers";
import { COLUMN_COLOR, DIM_OPACITY } from "./styles";

export interface GraphNodeViewProps {
  node: GraphNode;
  dimmed: boolean;
  onMouseEnter?: MouseEventHandler<SVGGElement>;
  onMouseLeave?: MouseEventHandler<SVGGElement>;
}

export function GraphNodeView({ node, dimmed, onMouseEnter, onMouseLeave }: GraphNodeViewProps) {
  const color = COLUMN_COLOR[node.column];
  const textX = node.x + 10;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: SVG node hover only highlights the path; the native <title> tooltip carries the text
    <g
      data-node-id={node.id}
      data-column={node.column}
      data-dimmed={dimmed ? "true" : undefined}
      opacity={dimmed ? DIM_OPACITY : 1}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      <title>{node.tooltip}</title>
      <rect
        x={node.x}
        y={node.y}
        width={node.width}
        height={node.height}
        rx={8}
        fill="var(--bg-surface)"
        stroke={color}
        strokeWidth={1.5}
      />
      <text
        x={textX}
        y={node.y + (node.sub ? 19 : 27)}
        fill="var(--text-primary)"
        fontSize={13}
        fontWeight={600}
      >
        {node.label}
      </text>
      {node.sub && (
        <text x={textX} y={node.y + 35} fill="var(--text-secondary)" fontSize={11}>
          {node.sub}
        </text>
      )}
    </g>
  );
}
