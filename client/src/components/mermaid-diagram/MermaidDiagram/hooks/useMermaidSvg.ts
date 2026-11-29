import { useEffect, useRef, useState } from "react";
import { looksLikeMermaid } from "../helpers";

export type MermaidState = "pending" | "ok" | "invalid";

let seq = 0;

/**
 * The SVG of a diagram, or null when mermaid cannot parse it. mermaid is
 * imported lazily (client-only). The source is VALIDATED with
 * `parse({ suppressErrors })` before rendering: on bad input mermaid otherwise
 * injects a "Syntax error" bomb graphic into the DOM instead of throwing.
 */
async function renderMermaid(src: string, isCancelled: () => boolean): Promise<string | null> {
  const mermaid = (await import("mermaid")).default;
  mermaid.initialize({ startOnLoad: false, theme: "dark", securityLevel: "strict" });
  const valid = await mermaid.parse(src, { suppressErrors: true });
  // Unmounted or the chart changed while parsing: skip the (DOM-touching) render.
  if (!valid || isCancelled()) return null;
  const { svg } = await mermaid.render(`dd-mermaid-${seq++}`, src);
  return svg;
}

/**
 * Renders `chart` into the element behind `ref` and reports the state: a text
 * that is not a diagram, fails to parse or fails to render is `invalid`.
 */
export function useMermaidSvg(chart: string) {
  const ref = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<MermaidState>("pending");

  useEffect(() => {
    let cancelled = false;
    const src = (chart ?? "").trim();
    if (!looksLikeMermaid(src)) {
      setState("invalid");
      return;
    }
    setState("pending");
    renderMermaid(src, () => cancelled)
      .then((svg) => {
        if (cancelled) return;
        if (svg == null) {
          setState("invalid");
          return;
        }
        if (ref.current) ref.current.innerHTML = svg;
        setState("ok");
      })
      .catch(() => {
        if (!cancelled) setState("invalid");
      });
    return () => {
      cancelled = true;
    };
  }, [chart]);

  return { ref, state };
}
