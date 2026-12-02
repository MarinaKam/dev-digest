import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../../../../../../../messages/en/blast.json";
import { makeBlast, makeDownstream } from "@/test/fixtures/blast";
import { BlastSummary } from "./BlastSummary";
import { blastStats } from "./helpers";

afterEach(cleanup);

function renderSummary(blast = makeBlast()) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ blast: messages }}>
      <BlastSummary blast={blast} />
    </NextIntlClientProvider>,
  );
}

describe("BlastSummary", () => {
  it("shows 2 symbols, 5 callers, 4 endpoints, 2 crons and no summary line", () => {
    const { container } = renderSummary();
    const chips = Array.from(container.querySelectorAll("strong")).map((n) => n.textContent);
    expect(chips).toEqual(["2", "5", "4", "2"]);
    expect(screen.getByText("cron")).toBeInTheDocument();
    expect(screen.queryByText(/changed symbols reach/)).toBeNull();
  });

  it("takes the callers cap from the response, not a constant", () => {
    renderSummary(makeBlast({ limits: { max_callers_per_symbol: 7, bfs_depth: 1 } }));
    expect(screen.getByTitle("Up to 7 callers per symbol, one hop")).toBeInTheDocument();
  });

  it("omits the cap tooltip when the cap is 0", () => {
    renderSummary(makeBlast({ limits: { max_callers_per_symbol: 0, bfs_depth: 1 } }));
    expect(screen.queryByTitle(/callers per symbol/)).toBeNull();
  });

  it("counts distinct endpoints", () => {
    const blast = makeBlast();
    const dup = makeDownstream({ symbol: "x", endpoints_affected: ["POST /checkout"], callers: [] });
    expect(blastStats({ downstream: [...blast.downstream.slice(0, 1), dup] }).endpoints).toBe(3);
  });
});
