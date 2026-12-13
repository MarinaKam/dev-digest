import type { ReactNode } from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ContextDocContent, ProjectContextList } from "@devdigest/shared";
import { NAV } from "@devdigest/ui";
import { makeContextDoc, makeContextDocContent, makeProjectContextList } from "@/test/fixtures/context";
import { makeRepo } from "@/test/fixtures/repos";
import common from "../../../../../../../messages/en/common.json";
import context from "../../../../../../../messages/en/context.json";

const NOW = new Date("2026-12-06T12:00:00Z");
const FIVE_MINUTES = 5 * 60_000;
const REPO = makeRepo({ id: "repo-1", full_name: "acme/axiom-lab" });

// What the hooks answer: the list as TanStack Query holds it, and the open file.
const read = vi.hoisted(() => ({
  list: undefined as ProjectContextList | undefined,
  file: undefined as ContextDocContent | undefined,
  loading: false,
  error: false,
  loadedAt: 0,
  doc: null as string | null,
  refetch: vi.fn(),
  select: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useParams: () => ({ repoId: "repo-1" }) }));
vi.mock("@/lib/query-params", () => ({ useQueryParams: () => ({ get: () => read.doc, set: read.select }) }));
vi.mock("@/lib/repo-context", () => ({ useRepoNotFound: () => false }));
vi.mock("@/lib/hooks/repos", () => ({ useRepos: () => ({ data: [REPO] }) }));
vi.mock("@/lib/hooks/context", async () => {
  const { useState } = await import("react");
  return {
    // A refetch moves `dataUpdatedAt`, as the real query does.
    useProjectContext: () => {
      const [loadedAt, setLoadedAt] = useState(read.loadedAt);
      return {
        data: read.list,
        isLoading: read.loading,
        isError: read.error,
        isFetching: false,
        dataUpdatedAt: loadedAt,
        refetch: () => {
          read.refetch();
          setLoadedAt(Date.now());
          return Promise.resolve();
        },
      };
    },
    useContextFile: () => ({ data: read.file, isLoading: false, refetch: vi.fn() }),
    useReindexContext: () => ({ mutate: vi.fn(), isPending: false }),
    useSaveContextFile: () => ({ mutate: vi.fn(), reset: vi.fn(), isPending: false, isError: false, isSuccess: false }),
  };
});
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

import { ProjectContextView } from "./ProjectContextView";

function renderView() {
  return render(
    <NextIntlClientProvider locale="en" messages={{ context, common }}>
      <ProjectContextView />
    </NextIntlClientProvider>,
  );
}

function twelveDocs() {
  return Array.from({ length: 12 }, (_, i) =>
    makeContextDoc({ path: `docs/doc-${i}.md`, kind: "docs", size_bytes: 1400, tokens: 350, used_by_agents: 0 }),
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  read.loadedAt = NOW.getTime() - FIVE_MINUTES;
  read.list = makeProjectContextList();
  read.file = makeContextDocContent();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
  read.doc = null;
  read.loading = false;
  read.error = false;
});

describe("ProjectContextView", () => {
  it("lists every document with kind and token count under the heading and globs", () => {
    renderView();
    expect(screen.getByText("PROJECT CONTEXT")).toBeTruthy();
    expect(screen.getByText("Matching **/{specs,docs,insights}/**/*.md")).toBeTruthy();
    const list = within(screen.getByRole("list", { name: "2 documents" }));
    expect(list.getByText("1.1k tokens")).toBeTruthy();
    expect(list.getByText("500 tokens")).toBeTruthy();
    expect(list.getByRole("button", { name: /docs\/architecture\.md/ })).toBeTruthy();
  });

  it("selects the first document on load and writes the choice to the URL on click", () => {
    renderView();
    const rows = screen.getAllByRole("button", { name: /\.md/ });
    expect(rows[0]?.getAttribute("aria-current")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: /docs\/architecture\.md/ }));
    expect(read.select).toHaveBeenCalledWith("doc", "docs/architecture.md");
  });

  it("filters by path", () => {
    read.list = makeProjectContextList({
      docs: [makeContextDoc({ path: "docs/api-guide.md" }), makeContextDoc({ path: "specs/billing.md" })],
    });
    renderView();
    fireEvent.change(screen.getByLabelText("Filter documents by path"), { target: { value: "api" } });
    expect(screen.getByRole("button", { name: /docs\/api-guide\.md/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /specs\/billing\.md/ })).toBeNull();
  });

  it("says so when the filter matches nothing", () => {
    renderView();
    fireEvent.change(screen.getByLabelText("Filter documents by path"), { target: { value: "zzz" } });
    expect(screen.getByText("No document matches the filter.")).toBeTruthy();
  });

  it("shows the locked footer with the compact total and the age, and the dot is hidden from assistive tech", () => {
    read.list = makeProjectContextList({ docs: twelveDocs(), total_tokens: 4200 });
    renderView();
    expect(screen.getByText("12 documents · ≈ 4.2k tokens total · refreshed 5m ago")).toBeTruthy();
    const dot = screen.getByText("●");
    expect(dot.getAttribute("aria-hidden")).toBe("true");
  });

  it("Refresh reads the list again and resets the age", () => {
    renderView();
    expect(screen.getByText(/refreshed 5m ago/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(read.refetch).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/refreshed 0s ago/)).toBeTruthy();
  });

  it("notes that the list is cut at the limit", () => {
    read.list = makeProjectContextList({ limited: true });
    renderView();
    expect(screen.getByText("Showing first 2 documents.")).toBeTruthy();
  });

  it("shows the empty state with the globs and no create control", () => {
    read.list = makeProjectContextList({ docs: [] });
    renderView();
    expect(screen.getByText("No spec files yet")).toBeTruthy();
    expect(screen.getByText(/matching \*\*\/\{specs,docs,insights\}\/\*\*\/\*\.md/)).toBeTruthy();
    expect(screen.queryByText(/Add a spec file/i)).toBeNull();
    expect(screen.queryByRole("button", { name: /new|create|add|folder|upload/i })).toBeNull();
  });

  it("says the repository is not cloned yet, not that it has no spec files", () => {
    read.list = makeProjectContextList({ state: "clone_missing", docs: [] });
    renderView();
    expect(screen.getByText(/clone is not available yet/)).toBeTruthy();
    expect(screen.queryByText("No spec files yet")).toBeNull();
    // Refresh stays reachable, the message tells the user to press it.
    expect(screen.getByRole("button", { name: "Refresh" })).toBeTruthy();
  });

  it("offers no new, folder or upload control on a populated page", () => {
    renderView();
    expect(screen.queryByRole("button", { name: /new|folder|upload|create|delete|rename/i })).toBeNull();
  });

  it("shows an error state with Retry when the list fails to load", () => {
    read.list = undefined;
    read.error = true;
    renderView();
    expect(screen.getByText("Couldn’t load project context")).toBeTruthy();
  });
});

describe("NAV", () => {
  it("has the Project Context item in the Workspace group, under the active repo", () => {
    const workspace = NAV.find((group) => group.section === "WORKSPACE");
    const item = workspace?.items.find((it) => it.key === "context");
    expect(item?.href).toBe("/repos/:repoId/context");
    expect(item?.label).toBe("Project Context");
  });
});
