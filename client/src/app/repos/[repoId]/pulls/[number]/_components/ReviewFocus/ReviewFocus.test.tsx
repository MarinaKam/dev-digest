import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReviewFocusItem } from "@devdigest/shared";
import brief from "../../../../../../../../messages/en/brief.json";
import { makePrFile } from "@/test/fixtures/smart-diff";
import { useBriefNavigation } from "../OverviewTab/hooks/useBriefNavigation";
import { ReviewFocus } from "./ReviewFocus";

const h = vi.hoisted(() => ({ setMany: vi.fn() }));

vi.mock("@/lib/query-params", () => ({ useQueryParams: () => ({ get: vi.fn(), set: vi.fn(), setMany: h.setMany }) }));
vi.mock("@/lib/hooks/pulls", () => ({
  usePullDetail: () => ({ data: { files: [makePrFile({ path: "src/a.ts" })] } }),
}));

const ITEMS: ReviewFocusItem[] = [
  { file: "src/a.ts", line: 12, reason: "The limit is applied here." },
  { file: "src/blast-only.ts", line: 3, reason: "Caller of the changed symbol." },
];

function Harness({ items, loading }: { items: ReviewFocusItem[]; loading?: boolean }) {
  const open = useBriefNavigation("pr-1");
  return <ReviewFocus items={items} loading={loading} onOpenFile={open} />;
}

function show(items: ReviewFocusItem[], loading = false) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ brief }}>
      <Harness items={items} loading={loading} />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => h.setMany.mockClear());
afterEach(cleanup);

describe("ReviewFocus", () => {
  it("items in stored order as a bulleted file:line — reason list, with the count badge after the title", () => {
    show(ITEMS);
    const badge = screen.getByLabelText("2 items");
    expect(badge).toHaveTextContent("2");
    expect(screen.getByText(brief.focus.title).compareDocumentPosition(badge) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const rows = screen.getAllByRole("listitem").map((row) => row.textContent);
    expect(rows).toEqual([
      "src/a.ts:12 — The limit is applied here.",
      "src/blast-only.ts:3 — Caller of the changed symbol.",
    ]);
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(["src/a.ts:12", "src/blast-only.ts:3"]);
  });

  it("click changed file → one setMany with tab=diff, file, line", () => {
    show(ITEMS);
    fireEvent.click(screen.getByRole("button", { name: /src\/a\.ts:12/ }));
    expect(h.setMany).toHaveBeenCalledTimes(1);
    expect(h.setMany).toHaveBeenCalledWith({ tab: "diff", file: "src/a.ts", line: "12", end: null, sev: null });
  });

  it("blast-only file → no navigation, inline 'File not in this PR's diff'", () => {
    show(ITEMS);
    fireEvent.click(screen.getByRole("button", { name: /blast-only/ }));
    expect(h.setMany).not.toHaveBeenCalled();
    expect(screen.getByText("File not in this PR's diff")).toBeInTheDocument();
  });

  it("empty → 'No focus items.'; loading → aria-busy placeholders", () => {
    show([]);
    expect(screen.getByText("No focus items.")).toBeInTheDocument();
    expect(screen.getByLabelText("0 items")).toHaveTextContent("0");
    cleanup();
    show(ITEMS, true);
    expect(screen.getByText(brief.focus.title).closest("section")).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
