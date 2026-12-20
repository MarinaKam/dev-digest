import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Agent } from "@devdigest/shared";
import agentsMessages from "../../../../../../../../messages/en/agents.json";
import evalMessages from "../../../../../../../../messages/en/eval.json";
import evalCaseMessages from "../../../../../../../../messages/en/evalCase.json";
import { ToastProvider } from "@/lib/toast";
import { makeEvalCaseList } from "@/test/fixtures/evals";

const ready = (data: unknown) => ({ data, isLoading: false, isError: false, refetch: vi.fn() });

vi.mock("@/lib/hooks/evals", async (orig) => ({
  ...(await orig<typeof import("@/lib/hooks/evals")>()),
  useEvalCases: () => ready(makeEvalCaseList({ cases: [] })),
  useEvalRuns: () => ready([]),
}));
vi.mock("@/lib/hooks/agents", () => ({
  useUpdateAgent: () => ({ mutate: vi.fn(), isPending: false, isSuccess: false, data: undefined }),
  useProviderModels: () => ({ data: [] }),
}));

import { AgentEditor } from "../../AgentEditor";

afterEach(cleanup);

const AGENT = { id: "ag1", name: "Security", provider: "openai", model: "gpt-4.1" } as Agent;

describe("AgentEditor tab=evals", () => {
  it("renders the Evals tab and not the Config form", () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <NextIntlClientProvider
          locale="en"
          messages={{ agents: agentsMessages, eval: evalMessages, evalCase: evalCaseMessages }}
        >
          <ToastProvider>
            <AgentEditor agent={AGENT} tab="evals" onTab={() => {}} />
          </ToastProvider>
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );
    expect(screen.getByRole("link", { name: "View full dashboard" })).toBeInTheDocument();
    expect(screen.queryByText("Save agent")).not.toBeInTheDocument();
    expect(screen.queryByText("Configuration")).not.toBeInTheDocument();
  });
});
