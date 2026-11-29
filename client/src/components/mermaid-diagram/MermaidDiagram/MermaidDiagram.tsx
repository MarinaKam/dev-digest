"use client";

import { useMermaidSvg } from "./hooks/useMermaidSvg";
import { boxFor } from "./styles";

interface MermaidDiagramProps {
  chart: string;
}

/** Renders a mermaid diagram string to inline SVG; junk or unparseable input renders nothing. */
export function MermaidDiagram({ chart }: MermaidDiagramProps) {
  const { ref, state } = useMermaidSvg(chart);

  // Not a (valid) diagram → render nothing rather than a broken box.
  if (state === "invalid") return null;

  return <div ref={ref} style={boxFor(state === "ok")} />;
}
