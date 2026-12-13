import type { ReactNode } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ProjectContextList } from "@devdigest/shared";
import { makeContextDocContent, makeContextDoc, makeProjectContextList } from "@/test/fixtures/context";

// A plain function, not a spy: a spy's rejected promise is reported by vitest as an unhandled error.
const server = vi.hoisted(() => ({
  paths: [] as string[],
  answer: (): Promise<unknown> => Promise.resolve(undefined),
}));
vi.mock("@/lib/api", () => ({
  api: {
    post: (path: string) => {
      server.paths.push(path);
      return server.answer();
    },
  },
}));

import { contextKeys, useReindexContext } from "./context";

function setup() {
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return { qc, wrapper };
}

function answerWith(list: ProjectContextList) {
  server.answer = () => Promise.resolve(list);
}

beforeEach(() => {
  server.paths = [];
});

describe("useReindexContext", () => {
  it("posts to the repo's reindex route and caches the answer as the list", async () => {
    const fresh = makeProjectContextList({ docs: [makeContextDoc({ path: "docs/new.md" })] });
    answerWith(fresh);
    const { qc, wrapper } = setup();
    qc.setQueryData(contextKeys.list("r1"), makeProjectContextList());
    const { result } = renderHook(() => useReindexContext("r1"), { wrapper });
    await act(() => result.current.mutateAsync());
    expect(server.paths).toEqual(["/repos/r1/context/reindex"]);
    expect(qc.getQueryData(contextKeys.list("r1"))).toEqual(fresh);
  });

  it("invalidates this repo's document texts and the index state, not another repo's", async () => {
    answerWith(makeProjectContextList());
    const { qc, wrapper } = setup();
    qc.setQueryData(contextKeys.file("r1", "a.md"), makeContextDocContent());
    qc.setQueryData(contextKeys.file("r2", "a.md"), makeContextDocContent());
    qc.setQueryData(["repo-intel-state", "r1"], { state: "ready" });
    const { result } = renderHook(() => useReindexContext("r1"), { wrapper });
    await act(() => result.current.mutateAsync());
    expect(qc.getQueryState(contextKeys.file("r1", "a.md"))?.isInvalidated).toBe(true);
    expect(qc.getQueryState(["repo-intel-state", "r1"])?.isInvalidated).toBe(true);
    expect(qc.getQueryState(contextKeys.file("r2", "a.md"))?.isInvalidated).toBe(false);
  });

  it("keeps the old list when the sync fails", async () => {
    server.answer = () => Promise.reject(new Error("502"));
    const { qc, wrapper } = setup();
    const old = makeProjectContextList();
    qc.setQueryData(contextKeys.list("r1"), old);
    const { result } = renderHook(() => useReindexContext("r1"), { wrapper });
    act(() => result.current.mutate());
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(qc.getQueryData(contextKeys.list("r1"))).toBe(old);
  });
});
