import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Risk } from "@devdigest/shared";
import brief from "../../../../../../../../messages/en/brief.json";
import { makePrFile } from "@/test/fixtures/smart-diff";
import { useBriefNavigation } from "../OverviewTab/hooks/useBriefNavigation";
import { RiskAreas } from "./RiskAreas";
import { parseRef } from "./helpers";

const h = vi.hoisted(() => ({ setMany: vi.fn() }));

vi.mock("@/lib/query-params", () => ({ useQueryParams: () => ({ get: vi.fn(), set: vi.fn(), setMany: h.setMany }) }));
vi.mock("@/lib/hooks/pulls", () => ({
  usePullDetail: () => ({ data: { files: [makePrFile({ path: "src/a.ts" }), makePrFile({ path: "src/b.ts" })] } }),
}));

const RISKS: Risk[] = [
  {
    kind: "security",
    title: "Secret in config",
    explanation: "A live key is committed.",
    severity: "high",
    file_refs: ["src/a.ts:10-14", "src/b.ts", "src/blast-only.ts:3"],
  },
  { kind: "weird", title: "Odd one", explanation: "Because.", severity: "low", file_refs: [] },
];

function Harness({ risks, loading }: { risks: Risk[]; loading?: boolean }) {
  const open = useBriefNavigation("pr-1");
  return <RiskAreas risks={risks} loading={loading} onOpenFile={open} />;
}

function show(risks: Risk[], loading = false) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ brief }}>
      <Harness risks={risks} loading={loading} />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => h.setMany.mockClear());
afterEach(cleanup);

describe("RiskAreas", () => {
  it("each risk: severity-coloured icon, title, refs as path[:start[-end]]", () => {
    const { container } = show(RISKS);
    expect(screen.getByText("Risk areas")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Secret in config" })).toBeInTheDocument();
    expect(container.querySelector('[data-severity="high"]')).toHaveStyle({ color: "var(--crit)" });
    expect(container.querySelector('[data-severity="low"]')).toHaveStyle({ color: "var(--sugg)" });
    for (const ref of RISKS.flatMap((risk) => risk.file_refs)) expect(screen.getByRole("button", { name: ref })).toBeInTheDocument();
  });

  it("expand toggles aria-expanded and the explanation", () => {
    show(RISKS);
    const toggle = screen.getByRole("button", { name: "Secret in config" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("A live key is committed.")).not.toBeInTheDocument();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("A live key is committed.")).toBeInTheDocument();
    fireEvent.click(toggle);
    expect(screen.queryByText("A live key is committed.")).not.toBeInTheDocument();
  });

  it("ref with start line → navigates to start; ref without line → file only", () => {
    show(RISKS);
    fireEvent.click(screen.getByRole("button", { name: "src/a.ts:10-14" }));
    expect(h.setMany).toHaveBeenLastCalledWith({ tab: "diff", file: "src/a.ts", line: "10" });
    fireEvent.click(screen.getByRole("button", { name: "src/b.ts" }));
    expect(h.setMany).toHaveBeenLastCalledWith({ tab: "diff", file: "src/b.ts", line: null });
    expect(h.setMany).toHaveBeenCalledTimes(2);
  });

  it("blast-only file → no navigation, inline 'File not in this PR's diff'", () => {
    show(RISKS);
    fireEvent.click(screen.getByRole("button", { name: "src/blast-only.ts:3" }));
    expect(h.setMany).not.toHaveBeenCalled();
    expect(screen.getByText("File not in this PR's diff")).toBeInTheDocument();
  });

  it("empty list → no risk areas message; loading → aria-busy placeholders", () => {
    show([]);
    expect(screen.getByText("No risk areas flagged.")).toBeInTheDocument();
    cleanup();
    show(RISKS, true);
    expect(screen.getByText("Risk areas").closest("section")).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByText("Secret in config")).not.toBeInTheDocument();
  });
});

describe("parseRef", () => {
  it("splits path, start and end", () => {
    expect(parseRef("a/b.ts")).toEqual({ path: "a/b.ts", start: null, end: null });
    expect(parseRef("a/b.ts:7")).toEqual({ path: "a/b.ts", start: 7, end: null });
    expect(parseRef("a/b.ts:7-9")).toEqual({ path: "a/b.ts", start: 7, end: 9 });
  });
});
