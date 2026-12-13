import { afterEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";

const mermaid = vi.hoisted(() => ({
  initialize: vi.fn(),
  parse: vi.fn(async () => true as boolean),
  render: vi.fn(async () => ({ svg: "<svg data-testid='diagram'></svg>" })),
}));
vi.mock("mermaid", () => ({ default: mermaid }));

import { useMermaidSvg } from "./useMermaidSvg";

afterEach(() => {
  vi.clearAllMocks();
  mermaid.parse.mockImplementation(async () => true);
});

describe("useMermaidSvg", () => {
  it("does not load mermaid for text that is not a diagram", () => {
    const { result } = renderHook(() => useMermaidSvg('{"type":"Buffer"}'));
    expect(result.current.state).toBe("invalid");
    expect(mermaid.parse).not.toHaveBeenCalled();
  });

  it("renders a parsed diagram into the element", async () => {
    const el = document.createElement("div");
    const { result } = renderHook(() => {
      const hook = useMermaidSvg("graph TD; A-->B");
      hook.ref.current = el;
      return hook;
    });
    await waitFor(() => expect(result.current.state).toBe("ok"));
    expect(el.innerHTML).toContain("svg");
    expect(mermaid.initialize).toHaveBeenCalledWith(expect.objectContaining({ securityLevel: "strict" }));
  });

  it("is invalid when mermaid cannot parse the diagram, and renders nothing", async () => {
    mermaid.parse.mockImplementation(async () => false);
    const { result } = renderHook(() => useMermaidSvg("graph TD; A-->"));
    await waitFor(() => expect(result.current.state).toBe("invalid"));
    expect(mermaid.render).not.toHaveBeenCalled();
  });

  it("is invalid when rendering throws", async () => {
    mermaid.render.mockRejectedValueOnce(new Error("boom"));
    const { result } = renderHook(() => useMermaidSvg("graph TD; A-->B"));
    await waitFor(() => expect(result.current.state).toBe("invalid"));
  });
});
