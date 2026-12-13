/**
 * Test fixtures for the blast radius card: the `GET /pulls/:id/blast` body
 * (`BlastRadius`), one caller and one downstream entry, each parsed with its
 * shared Zod contract. `makeBlast()` is the demo map: 2 symbols, 5 callers,
 * 4 endpoints, 2 crons.
 */
import { BlastCaller, BlastRadius, DownstreamImpact } from "@devdigest/shared";

export function makeCaller(overrides: Partial<BlastCaller> = {}): BlastCaller {
  return BlastCaller.strict().parse({
    name: "handleCharge",
    file: "src/billing/charge.ts",
    line: 42,
    endpoints: [],
    crons: [],
    ...overrides,
  });
}

export function makeDownstream(overrides: Partial<DownstreamImpact> = {}): DownstreamImpact {
  return DownstreamImpact.strict().parse({
    symbol: "chargeCustomer",
    callers: [makeCaller()],
    endpoints_affected: [],
    crons_affected: [],
    ...overrides,
  });
}

export function makeBlast(overrides: Partial<BlastRadius> = {}): BlastRadius {
  return BlastRadius.strict().parse({
    changed_symbols: [
      { name: "chargeCustomer", file: "src/billing/charge.ts", kind: "function" },
      { name: "refundCharge", file: "src/billing/refund.ts", kind: "function" },
    ],
    downstream: [
      makeDownstream({
        symbol: "chargeCustomer",
        callers: [
          makeCaller({
            name: "postCheckout",
            file: "src/routes/checkout.ts",
            line: 18,
            endpoints: ["POST /checkout"],
          }),
          makeCaller({
            name: "postSubscribe",
            file: "src/routes/subscribe.ts",
            line: 31,
            endpoints: ["POST /subscribe", "GET /subscribe/status"],
          }),
          makeCaller({
            name: "renewSubscriptions",
            file: "src/jobs/renew.ts",
            line: 12,
            crons: ["renew-subscriptions"],
          }),
        ],
        endpoints_affected: ["POST /checkout", "POST /subscribe", "GET /subscribe/status"],
        crons_affected: ["renew-subscriptions"],
      }),
      makeDownstream({
        symbol: "refundCharge",
        callers: [
          makeCaller({
            name: "postRefund",
            file: "src/routes/refund.ts",
            line: 22,
            endpoints: ["POST /refund"],
          }),
          makeCaller({
            name: "reconcileRefunds",
            file: "src/jobs/reconcile.ts",
            line: 9,
            crons: ["reconcile-refunds"],
          }),
        ],
        endpoints_affected: ["POST /refund"],
        crons_affected: ["reconcile-refunds"],
      }),
    ],
    summary: "2 changed symbols reach 5 callers, 4 endpoints and 2 crons.",
    degraded: false,
    reason: null,
    index_status: "full",
    indexed_sha: "a1b2c3d",
    history: [
      {
        pr_number: 17,
        title: "Retry failed charges",
        merged_at: "2026-11-20T09:00:00.000Z",
        author: "octocat",
        files_overlap: ["src/billing/charge.ts"],
        notes: "",
      },
    ],
    limits: { max_callers_per_symbol: 20, bfs_depth: 2 },
    ...overrides,
  });
}
