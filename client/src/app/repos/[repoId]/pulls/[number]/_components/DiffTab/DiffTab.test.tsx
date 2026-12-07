import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { PrFile, ReviewRecord, SmartDiff } from "@devdigest/shared";
import prReview from "../../../../../../../../messages/en/prReview.json";
import brief from "../../../../../../../../messages/en/brief.json";
import shell from "../../../../../../../../messages/en/shell.json";
import { makeFinding, makePrFile, makeReview, makeSmartDiff, makeSmartFile } from "@/test/fixtures/smart-diff";
import { DiffTab } from "./DiffTab";

// Spies and per-test data come from vi.hoisted: vi.mock factories run before imports.
const h = vi.hoisted(() => ({
  mutate: vi.fn(),
  set: vi.fn(),
  order: null as string | null,
  file: null as string | null,
  line: null as string | null,
  reviews: [] as ReviewRecord[],
  smartDiff: undefined as SmartDiff | undefined,
  comments: [] as never[],
}));

vi.mock("@/lib/hooks/reviews", () => ({
  usePrComments: () => ({ data: h.comments }),
  usePrReviews: () => ({ data: h.reviews }),
  useSmartDiff: () => ({ data: h.smartDiff, isPending: false, isError: false, refetch: vi.fn() }),
  useCreatePrComment: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useFindingAction: () => ({ isPending: false, mutate: h.mutate }),
}));

vi.mock("@/lib/query-params", () => ({
  useQueryParams: () => ({ get: (key: string) => ({ order: h.order, file: h.file, line: h.line })[key] ?? null, set: h.set }),
}));

const PATCH = ["@@ -8,3 +10,5 @@", " export function retry() {", "+const retries = 3;", "+const key = 1;", " }"].join("\n");

// GitHub order: README first, so Smart order and Original order differ.
const FILES: PrFile[] = [
  makePrFile({ path: "README.md" }),
  makePrFile({ path: "src/retry.ts", patch: PATCH }),
  makePrFile({ path: "pnpm-lock.yaml" }),
  makePrFile({ path: "src/index.ts" }),
  makePrFile({ path: "src/util.ts" }),
  makePrFile({ path: "test/retry.test.ts" }),
];

const BLOCKER = makeFinding({ id: "f-blocker", title: "Hardcoded retry key", file: "src/retry.ts", start_line: 11, end_line: 11 });
const WARNING = makeFinding({ id: "f-warning", severity: "WARNING", category: "bug", title: "Unbounded retry count", file: "src/retry.ts", start_line: 12, end_line: 12 });
const OFF_PATCH = makeFinding({ id: "f-off", severity: "SUGGESTION", category: "style", title: "Stale constant", file: "src/retry.ts", start_line: 99, end_line: 99 });

function smartDiff(retryLines: number[]): SmartDiff {
  return makeSmartDiff({
    core: [makeSmartFile("src/retry.ts", retryLines), makeSmartFile("src/util.ts")],
    tests: [makeSmartFile("test/retry.test.ts")],
    wiring: [makeSmartFile("src/index.ts")],
    docs: [makeSmartFile("README.md")],
    boilerplate: [makeSmartFile("pnpm-lock.yaml")],
  });
}

function renderTab() {
  return render(
    <NextIntlClientProvider locale="en" messages={{ prReview, shell, brief }}>
      <DiffTab prId="pr-1" files={FILES} />
    </NextIntlClientProvider>,
  );
}

function withFindings() {
  h.reviews = [makeReview({ findings: [BLOCKER, WARNING, OFF_PATCH] })];
  h.smartDiff = smartDiff([11, 12, 99]);
  renderTab();
}

const GROUP_LABEL = /^(Core logic|Tests|Wiring|Docs|Boilerplate)$/;

function groupRegion(label: string): HTMLElement {
  return screen.getByRole("region", { name: label });
}

/** The group header: the button that opens and closes the group. */
function groupButton(label: string): HTMLElement {
  return within(groupRegion(label)).getByRole("button", { name: new RegExp(`^${label}`) });
}

/** The inline findings under one code line, by the line number. */
function lineFindings(line: number): HTMLElement {
  return screen.getByRole("region", { name: `Findings on line ${line}` });
}

const scrollIntoView = vi.fn();

beforeEach(() => {
  h.mutate.mockClear();
  h.set.mockClear();
  h.order = null;
  h.file = null;
  h.line = null;
  HTMLElement.prototype.scrollIntoView = scrollIntoView;
  scrollIntoView.mockClear();
  h.reviews = [];
  h.smartDiff = undefined;
});
afterEach(cleanup);

describe("DiffTab Smart Diff groups", () => {
  it("shows the five groups in order with file counts, opens code groups, collapses Docs and Boilerplate, and lists the lock file under Boilerplate", () => {
    h.smartDiff = smartDiff([]);
    renderTab();

    const regions = screen.getAllByRole("region");
    expect(regions).toHaveLength(5);
    const names = regions.map((r) => within(r).getByText(GROUP_LABEL).textContent);
    expect(names).toEqual(["Core logic", "Tests", "Wiring", "Docs", "Boilerplate"]);
    expect(within(groupRegion("Core logic")).getByText("2 files")).toBeInTheDocument();
    expect(within(groupRegion("Boilerplate")).getByText("1 files")).toBeInTheDocument();
    for (const label of ["Core logic", "Tests", "Wiring"]) {
      expect(groupButton(label)).toHaveAttribute("aria-expanded", "true");
    }
    for (const label of ["Docs", "Boilerplate"]) {
      expect(groupButton(label)).toHaveAttribute("aria-expanded", "false");
    }
    expect(screen.queryByText("pnpm-lock.yaml")).not.toBeInTheDocument();
    expect(screen.getByText(/hasn't been run yet/)).toBeInTheDocument();

    fireEvent.click(groupButton("Boilerplate"));

    expect(groupButton("Boilerplate")).toHaveAttribute("aria-expanded", "true");
    expect(within(groupRegion("Boilerplate")).getByText("pnpm-lock.yaml")).toBeInTheDocument();
  });

  it("dims an empty group as '0 files' and does not let it open", () => {
    h.smartDiff = makeSmartDiff({ core: FILES.map((f) => makeSmartFile(f.path)) });
    renderTab();

    expect(within(groupRegion("Wiring")).getByText("0 files")).toBeInTheDocument();
    expect(groupButton("Wiring")).toBeDisabled();
    expect(groupButton("Wiring")).toHaveAttribute("aria-expanded", "false");
  });
});

describe("DiffTab findings in the diff", () => {
  it("counts flagged files in the group header, marks the file, and puts each card right under its line", () => {
    withFindings();

    const flag = within(groupRegion("Core logic")).getByRole("img", { name: "1 files with findings" });
    expect(flag).toHaveTextContent(/^1$/); // two findings in one file: 1 file, not 2 or 3
    expect(screen.getAllByRole("img", { name: /files with findings/ })).toHaveLength(1);
    expect(screen.getAllByRole("img", { name: "Has findings" })).toHaveLength(1);
    const retryFile = within(groupRegion("Core logic")).getByRole("button", { name: /^src\/retry\.ts/, expanded: true });
    expect(within(retryFile).getByRole("img", { name: "Has findings" })).toBeInTheDocument();
    expect(screen.queryByText(/hasn't been run yet/)).not.toBeInTheDocument();

    // Each card sits in the findings region of its own line, not of the neighbour.
    expect(within(lineFindings(11)).getByText("Hardcoded retry key")).toBeInTheDocument();
    expect(within(lineFindings(11)).queryByText("Unbounded retry count")).not.toBeInTheDocument();
    expect(within(lineFindings(12)).getByText("Unbounded retry count")).toBeInTheDocument();
    expect(within(lineFindings(12)).queryByText("Hardcoded retry key")).not.toBeInTheDocument();
    // One marker label per flagged line: the blocker on line 11, the warning on line 12.
    expect(screen.getAllByText("blocker")).toHaveLength(1);
    expect(screen.getAllByText("warning")).toHaveLength(1);
  });

  it("lists a finding whose line is not in the patch under 'Findings outside the diff', not under a line", () => {
    withFindings();

    const outside = screen.getByRole("region", { name: "Findings outside the diff" });
    expect(within(outside).getByText("Stale constant")).toBeInTheDocument();
    expect(within(outside).queryByText("Hardcoded retry key")).not.toBeInTheDocument();
    expect(within(lineFindings(11)).queryByText("Stale constant")).not.toBeInTheDocument();
  });

  it("sends accept for the finding under the line with its id and the PR id", () => {
    withFindings();

    fireEvent.click(within(lineFindings(11)).getByText("Accept"));

    expect(h.mutate).toHaveBeenCalledTimes(1);
    expect(h.mutate).toHaveBeenCalledWith({ findingId: "f-blocker", action: "accept", prId: "pr-1" });
  });

  it("hides the cards with the toggle but keeps the severity label and the file dot, and shows them again", () => {
    withFindings();

    fireEvent.click(screen.getByText("Hide comments (3)"));

    expect(screen.queryByText("Hardcoded retry key")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Findings outside the diff" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /^Findings on line/ })).not.toBeInTheDocument();
    expect(screen.getAllByText("blocker")).toHaveLength(1);
    expect(screen.getAllByText("warning")).toHaveLength(1);
    expect(screen.getAllByRole("img", { name: "Has findings" })).toHaveLength(1);

    fireEvent.click(screen.getByText("Show comments (3)"));

    expect(within(lineFindings(11)).getByText("Hardcoded retry key")).toBeInTheDocument();
  });
});

describe("DiffTab file order", () => {
  it("sets ?order=original from the toggle, and renders the flat GitHub order, still with the dot", () => {
    withFindings();
    const toggle = within(screen.getByRole("group", { name: "File order" }));
    expect(toggle.getByRole("button", { name: "Smart order" })).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(toggle.getByRole("button", { name: "Original order" }));
    expect(h.set).toHaveBeenCalledWith("order", "original");

    cleanup();
    h.order = "original";
    renderTab();

    expect(screen.queryByRole("region", { name: "Core logic" })).not.toBeInTheDocument();
    const paths = screen
      .getAllByText(/^(README\.md|src\/retry\.ts|pnpm-lock\.yaml|src\/index\.ts|src\/util\.ts|test\/retry\.test\.ts)$/)
      .map((n) => n.textContent);
    expect(paths).toEqual(FILES.map((f) => f.path));
    expect(screen.getAllByRole("img", { name: "Has findings" })).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Original order" })).toHaveAttribute("aria-pressed", "true");
  });
});

describe("DiffTab opens at ?file and ?line", () => {
  it("file+line params -> group and card open, row highlighted, scrollIntoView called", () => {
    h.smartDiff = smartDiff([]);
    h.file = "src/retry.ts";
    h.line = "11";
    const { container } = renderTab();

    expect(groupButton("Core logic")).toHaveAttribute("aria-expanded", "true");
    const row = container.querySelector("[data-target-line]");
    expect(row).toHaveTextContent("const retries = 3;");
    // An early line scrolls its card (header stays visible), not the row.
    expect(scrollIntoView.mock.contexts).toContain(row?.closest("[data-target]"));
  });

  it("opens a collapsed Docs group for a file inside it", () => {
    h.smartDiff = smartDiff([]);
    h.file = "README.md";
    renderTab();

    expect(groupButton("Docs")).toHaveAttribute("aria-expanded", "true");
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it("line outside -> DiffTab passes the translated brief note down and it is shown", () => {
    h.smartDiff = smartDiff([]);
    h.file = "src/retry.ts";
    h.line = "99";
    renderTab();

    expect(screen.getByRole("note")).toHaveTextContent("Line 99 is not among the shown lines of this diff.");
  });

  it("a file that is not changed opens nothing, and a bad line keeps just the file", () => {
    h.smartDiff = smartDiff([]);
    h.file = "nope.ts";
    h.line = "11";
    const { container } = renderTab();
    expect(container.querySelector("[data-target-line]")).toBeNull();
    expect(groupButton("Docs")).toHaveAttribute("aria-expanded", "false");
    expect(scrollIntoView).not.toHaveBeenCalled();

    cleanup();
    h.file = "src/retry.ts";
    h.line = "abc";
    renderTab();
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it("order=original survives with file/line: flat list, row highlighted", () => {
    h.order = "original";
    h.file = "src/retry.ts";
    h.line = "11";
    const { container } = renderTab();

    expect(screen.queryByRole("region", { name: "Core logic" })).not.toBeInTheDocument();
    expect(container.querySelector("[data-target-line]")).toHaveTextContent("const retries = 3;");
    expect(h.set).not.toHaveBeenCalled();
  });
});
