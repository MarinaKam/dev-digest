import { describe, it, expect } from "vitest";
import { AgentContextAttachments, BriefView, PrBrief, AgentSkillLink, type BlastCaller, BlastRadius, ContextDoc, ContextDocContent, ProjectContextList, Repo, RepoAccessProblem, PrMeta, RunSummary, RunTrace, Skill } from "@devdigest/shared";
import { makeRepo, makeRepoAccessProblem } from "./repos";
import { makePull } from "./pulls";
import { makeRun, makeRunTrace } from "./runs";
import { makeAgentSkillLink, makeSkill } from "./skills";
import { makeRepoAccessRefusal } from "./api-errors";
import { makeBlast, makeCaller } from "./blast";
import { makeBriefView, makePrBrief } from "./brief";
import {
  makeAgentContextAttachments,
  makeContextDoc,
  makeContextDocContent,
  makeProjectContextList,
} from "./context";

// Bypasses the factories' types, as a stale fixture or a spread would.
const loose = <T,>(value: Record<string, unknown>) => value as unknown as Partial<T>;

describe("fixture factories", () => {
  it.each([
    ["makeRepo", () => makeRepo(), Repo],
    ["makeRepoAccessProblem", () => makeRepoAccessProblem(), RepoAccessProblem],
    ["makePull", () => makePull(), PrMeta],
    ["makeRun", () => makeRun(), RunSummary],
    ["makeRunTrace", () => makeRunTrace(), RunTrace],
    ["makeSkill", () => makeSkill(), Skill],
    ["makeAgentSkillLink", () => makeAgentSkillLink(), AgentSkillLink],
    ["makeBlast", () => makeBlast(), BlastRadius],
    ["makePrBrief", () => makePrBrief(), PrBrief],
    ["makeBriefView", () => makeBriefView(), BriefView],
    ["makeContextDoc", () => makeContextDoc(), ContextDoc],
    ["makeProjectContextList", () => makeProjectContextList(), ProjectContextList],
    ["makeContextDocContent", () => makeContextDocContent(), ContextDocContent],
    ["makeAgentContextAttachments", () => makeAgentContextAttachments(), AgentContextAttachments],
  ] as const)("%s builds a value its contract accepts as is", (_name, make, schema) => {
    const value = make();
    expect(schema.strict().parse(value)).toEqual(value);
  });

  it("applies overrides", () => {
    expect(makeRepo({ clone_status: "failed" }).clone_status).toBe("failed");
    expect(makePull({ number: 7 }).number).toBe(7);
    expect(makeRun({ status: "cancelled" }).status).toBe("cancelled");
  });

  it("throws on a fixture the API would not send", () => {
    expect(() => makeRepo(loose<Repo>({ clone_status: undefined }))).toThrow(/clone_status/);
    expect(() => makeRepo(loose<Repo>({ clone_status: "done" }))).toThrow(/clone_status/);
    expect(() => makeRepo(loose<Repo>({ cloneStatus: "ready" }))).toThrow(/cloneStatus/);
    expect(() => makeRepoAccessProblem(loose<RepoAccessProblem>({ code: "forbidden" }))).toThrow(/code/);
    expect(() => makePull(loose<PrMeta>({ status: "draft" }))).toThrow(/status/);
    expect(() => makeRun(loose<RunSummary>({ cost_usd: "0.01" }))).toThrow(/cost_usd/);
    expect(() => makeRun(loose<RunSummary>({ status: "finished" }))).toThrow(/status/);
    expect(() => makeRunTrace(loose<RunTrace>({ stats: { duration_ms: 1 } }))).toThrow(/stats/);
  });

  it("builds a refused PR-list read as apiFetch throws it", () => {
    const err = makeRepoAccessRefusal({ code: "auth_failed" });
    expect(err).toMatchObject({ status: 424, code: "repo_access_problem" });
    expect(RepoAccessProblem.parse(err.details)).toMatchObject({ code: "auth_failed", source: "pr_sync" });
    expect(() => makeRepoAccessRefusal(loose<RepoAccessProblem>({ source: "webhook" }))).toThrow(/source/);
  });

  it("builds the demo blast map and rejects a caller field the API does not send", () => {
    const blast = makeBlast();
    const callers = blast.downstream.flatMap((d) => d.callers);
    expect(blast.changed_symbols).toHaveLength(2);
    expect(callers).toHaveLength(5);
    expect(new Set(callers.flatMap((c) => c.endpoints))).toHaveLength(4);
    expect(new Set(callers.flatMap((c) => c.crons))).toHaveLength(2);
    expect(blast).toMatchObject({ index_status: "full", degraded: false, reason: null, indexed_sha: "a1b2c3d" });
    expect(makeBlast({ degraded: true, reason: "no_data" }).reason).toBe("no_data");
    expect(() => makeCaller(loose<BlastCaller>({ crons: undefined }))).toThrow(/crons/);
    expect(() => makeBlast(loose<BlastRadius>({ reason: "stale" }))).toThrow(/reason/);
  });

  it("sums the list tokens and rejects a document field the API does not send", () => {
    const list = makeProjectContextList();
    expect(list.total_tokens).toBe(list.docs.reduce((sum, d) => sum + d.tokens, 0));
    expect(makeProjectContextList({ state: "clone_missing", docs: [] }).total_tokens).toBe(0);
    expect(() => makeContextDoc(loose<ContextDoc>({ kind: "notes" }))).toThrow(/kind/);
    expect(() => makeContextDoc(loose<ContextDoc>({ tokens: -1 }))).toThrow(/tokens/);
    expect(() => makeContextDoc(loose<ContextDoc>({ usedByAgents: 1 }))).toThrow(/usedByAgents/);
  });
});
