import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { AgentContextAttachments, ContextDoc } from "@devdigest/shared";
import contextMessages from "../../../../../../../../messages/en/context.json";
import agentsMessages from "../../../../../../../../messages/en/agents.json";
import { makeAgentContextAttachments, makeContextDoc, makeContextDocContent, makeProjectContextList } from "@/test/fixtures/context";
import { TABS } from "../../../constants";

const hooks = vi.hoisted(() => ({
  mutate: vi.fn(),
  refetch: vi.fn(),
  docs: [] as unknown[],
  state: { paths: [] as string[], inherited: [] as { path: string; skill: string }[] },
  listeners: new Set<() => void>(),
  file: undefined as unknown,
  saveError: false,
}));

vi.mock("@/lib/repo-context", () => ({
  useActiveRepo: () => ({ activeRepo: { id: "r1" }, ready: true }),
}));

vi.mock("@/lib/hooks/context", async () => {
  const { useEffect, useReducer } = await import("react");
  return {
    useProjectContext: () => ({
      data: { docs: hooks.docs },
      isLoading: false,
      isError: false,
      refetch: hooks.refetch,
    }),
    useAgentContext: () => {
      const [, bump] = useReducer((n: number) => n + 1, 0);
      useEffect(() => {
        hooks.listeners.add(bump);
        return () => void hooks.listeners.delete(bump);
      }, []);
      return { data: { ...hooks.state }, isLoading: false, isError: false, refetch: hooks.refetch };
    },
    useSetAgentContext: () => ({
      isError: hooks.saveError,
      mutate: (input: { paths: string[] }) => {
        hooks.mutate(input);
        hooks.state = { ...hooks.state, paths: input.paths };
        for (const l of hooks.listeners) l();
      },
    }),
    useContextFile: () => ({ data: hooks.file, isLoading: false, isError: false, refetch: vi.fn() }),
  };
});

import { ContextTab } from "./ContextTab";

const A = makeContextDoc({ path: "specs/a.md", tokens: 120 });
const B = makeContextDoc({ path: "specs/b.md", tokens: 197 });
const C = makeContextDoc({ path: "docs/c.md", kind: "docs", tokens: 50 });

function setup(docs: ContextDoc[], attachments: Partial<AgentContextAttachments> = {}) {
  hooks.docs = makeProjectContextList({ docs }).docs;
  const a = makeAgentContextAttachments({ paths: [], inherited: [], ...attachments });
  hooks.state = { paths: a.paths, inherited: a.inherited };
  render(
    <NextIntlClientProvider locale="en" messages={{ context: contextMessages, agents: agentsMessages }}>
      <ContextTab agentId="ag1" />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  hooks.mutate.mockReset();
  hooks.refetch.mockReset();
  hooks.listeners.clear();
  hooks.file = undefined;
  hooks.saveError = false;
});
afterEach(cleanup);

const order = () => screen.getAllByRole("checkbox").map((b) => b.getAttribute("aria-label"));

describe("ContextTab", () => {
  it("renders header, badge, hint and rows with tokens, attached first in stored order", () => {
    setup([A, B, C], { paths: ["specs/b.md"] });
    expect(screen.getByRole("heading", { name: "Project context" })).toBeInTheDocument();
    expect(screen.getByText("1 of 3 attached")).toBeInTheDocument();
    expect(screen.getByText(/Order matters/)).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Filter documents…")).toBeInTheDocument();
    expect(order()).toEqual(["specs/b.md", "docs/c.md", "specs/a.md"]);
    expect(screen.getByText("197 tokens")).toBeInTheDocument();
    expect(screen.getByText("120 tokens")).toBeInTheDocument();
  });

  it("filter SPECS/ keeps only rows under specs/ and keeps the counter (EC-21)", () => {
    setup([A, B, C], { paths: ["docs/c.md"] });
    fireEvent.change(screen.getByPlaceholderText("Filter documents…"), { target: { value: "SPECS/" } });
    expect(order()).toEqual(["specs/a.md", "specs/b.md"]);
    expect(screen.getByText("1 of 3 attached")).toBeInTheDocument();
  });

  it("shows the empty state with a Refresh action", () => {
    setup([]);
    expect(screen.getByText("No documents found")).toBeInTheDocument();
    expect(screen.getByText("Add markdown to specs/ · docs/ · insights/ in the repo, then Refresh.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(hooks.refetch).toHaveBeenCalled();
  });

  it("checking a document sends the whole list with the new path last", () => {
    setup([A, B, C], { paths: ["specs/b.md"] });
    fireEvent.click(screen.getByRole("checkbox", { name: "specs/a.md" }));
    expect(hooks.mutate).toHaveBeenCalledWith({ paths: ["specs/b.md", "specs/a.md"] });
    expect(screen.getByText("2 of 3 attached")).toBeInTheDocument();
  });

  it("keeps a stored path that is gone listed, checked and marked; it counts in N (Q3)", () => {
    setup([A], { paths: ["specs/gone.md"] });
    const row = screen.getByTestId("context-row-specs/gone.md");
    expect(within(row).getByText("not found in this repository")).toBeInTheDocument();
    expect(within(row).getByRole("checkbox")).toBeChecked();
    expect(screen.getByText("1 of 1 attached")).toBeInTheDocument();
    fireEvent.click(within(row).getByRole("checkbox"));
    expect(hooks.mutate).toHaveBeenCalledWith({ paths: [] });
  });

  it("shows an inline alert when saving fails and keeps the stored list", () => {
    hooks.saveError = true;
    setup([A, B, C], { paths: ["specs/b.md"] });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Couldn’t save the attached documents. The previous list is kept.",
    );
    expect(order()).toEqual(["specs/b.md", "docs/c.md", "specs/a.md"]);
    expect(screen.getByText("1 of 3 attached")).toBeInTheDocument();
  });

  it("shows no alert when saving did not fail", () => {
    setup([A, B, C], { paths: ["specs/b.md"] });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("footer shows the per-run total and breakdown without a badge", () => {
    setup([A, B, C], {
      paths: ["specs/a.md", "specs/b.md"],
      inherited: [{ path: "docs/c.md", skill: "s" }],
    });
    expect(screen.getByText("≈ 367 tokens per run")).toBeInTheDocument();
    expect(screen.getByText("317 from this agent · 50 from skills")).toBeInTheDocument();
    expect(screen.getByText(/Injected as an untrusted block/)).toBeInTheDocument();
    expect(screen.queryByText("over 4K soft cap")).toBeNull();
  });

  it("shows the soft-cap badge at 4,001 tokens and still saves", () => {
    const big = makeContextDoc({ path: "specs/big.md", tokens: 4001 });
    setup([big, A]);
    fireEvent.click(screen.getByRole("checkbox", { name: "specs/big.md" }));
    expect(hooks.mutate).toHaveBeenCalledWith({ paths: ["specs/big.md"] });
    expect(screen.getByText("over 4K soft cap")).toBeInTheDocument();
    expect(screen.getByText("≈ 4k tokens per run")).toBeInTheDocument();
  });

  it("Attach in the preview drawer checks the row and raises the counter", () => {
    hooks.file = makeContextDocContent({ path: "specs/a.md", tokens: 120 });
    setup([A, B]);
    expect(screen.getByText("0 of 2 attached")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Preview specs/a.md" }));
    fireEvent.click(screen.getByRole("button", { name: "Attach" }));
    expect(hooks.mutate).toHaveBeenCalledWith({ paths: ["specs/a.md"] });
    expect(screen.getByText("1 of 2 attached")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "specs/a.md" })).toBeChecked();
  });

  it("gives every checkbox the document path as its accessible name (NFR-6)", () => {
    setup([A, B]);
    expect(screen.getByRole("checkbox", { name: "specs/a.md" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "specs/b.md" })).toBeInTheDocument();
  });

  it("lists the editor tabs in the order Config, Skills, Context", () => {
    expect(TABS.slice(0, 3).map((tab) => tab.key)).toEqual(["config", "skills", "context"]);
    expect(agentsMessages.editor.tabs.context).toBe("Context");
  });
});
