import { describe, expect, it } from "vitest";
import { looksLikeMermaid } from "./helpers";

describe("looksLikeMermaid", () => {
  it("accepts text that starts with a diagram keyword", () => {
    expect(looksLikeMermaid("  flowchart LR\n A-->B")).toBe(true);
    expect(looksLikeMermaid("stateDiagram-v2\n [*] --> A")).toBe(true);
  });

  it("rejects prose, JSON and empty text", () => {
    expect(looksLikeMermaid("The graph shows")).toBe(false);
    expect(looksLikeMermaid('{"type":"Buffer"}')).toBe(false);
    expect(looksLikeMermaid("")).toBe(false);
  });
});
