import { describe, it, expect } from "vitest";
import { makeBlast, makeCaller, makeDownstream } from "@/test/fixtures/blast";
import { buildGraph, highlightFor } from "./helpers";

const graph = buildGraph(makeBlast());

describe("buildGraph", () => {
  it("builds 2 symbols, 5 callers, 4 endpoints and 2 crons", () => {
    expect(graph.counts).toEqual({ symbol: 2, caller: 5, endpoint: 4, cron: 2 });
    expect(graph.nodes).toHaveLength(13);
  });

  it("uses stable ids and one bezier path per edge", () => {
    const ids = graph.nodes.map((n) => n.id);
    expect(ids).toContain("sym:chargeCustomer");
    expect(ids).toContain("call:src/routes/checkout.ts:18:postCheckout");
    expect(ids).toContain("ep:POST /checkout");
    expect(ids).toContain("cron:renew-subscriptions");
    expect(graph.edges.every((e) => e.path.startsWith("M ") && e.path.includes(" C "))).toBe(true);
  });

  it("dedupes a caller that appears in two groups", () => {
    const shared = makeCaller({ name: "shared", file: "src/a.ts", line: 3 });
    const g = buildGraph(
      makeBlast({
        downstream: [
          makeDownstream({ symbol: "chargeCustomer", callers: [shared] }),
          makeDownstream({ symbol: "refundCharge", callers: [shared] }),
        ],
      }),
    );
    expect(g.counts.caller).toBe(1);
    expect(g.edges.filter((e) => e.to === "call:src/a.ts:3:shared")).toHaveLength(2);
  });
});

describe("highlightFor", () => {
  it("keeps only the downstream of a symbol", () => {
    const h = highlightFor(graph, "sym:refundCharge");
    expect([...(h?.nodes ?? [])].sort()).toEqual([
      "call:src/jobs/reconcile.ts:9:reconcileRefunds",
      "call:src/routes/refund.ts:22:postRefund",
      "cron:reconcile-refunds",
      "ep:POST /refund",
      "sym:refundCharge",
    ]);
    expect(h?.edges.size).toBe(4);
  });

  it("keeps the upstream of a cron", () => {
    const h = highlightFor(graph, "cron:renew-subscriptions");
    expect([...(h?.nodes ?? [])].sort()).toEqual([
      "call:src/jobs/renew.ts:12:renewSubscriptions",
      "cron:renew-subscriptions",
      "sym:chargeCustomer",
    ]);
  });

  it("dims nothing for a caller, an unknown id or no hover", () => {
    expect(highlightFor(graph, "call:src/routes/refund.ts:22:postRefund")).toBeNull();
    expect(highlightFor(graph, "nope")).toBeNull();
    expect(highlightFor(graph, null)).toBeNull();
  });
});
