/* AgentEditor — basic agent config editor (model + system prompt). Later
   milestones add Skills/Evals/Stats/CI tabs; the starter ships Config only.
   Tab state still lives in ?tab= for forward-compatibility. */
"use client";

import { useTranslations } from "next-intl";
import { Tabs } from "@devdigest/ui";
import type { Agent } from "@devdigest/shared";
import { ConfigTab } from "./_components/ConfigTab";
import { SkillsTab } from "./_components/SkillsTab";
import { ContextTab } from "./_components/ContextTab";
import { CiTab } from "./_components/CiTab";
import { EvalsTab } from "./_components/EvalsTab";
import { AgentStatsTab } from "./_components/AgentStatsTab";
import { TABS } from "../constants";
import { s } from "./styles";

/** Tabs that replace the Config form; any other value falls back to it. */
const SIDE_TABS = new Set(["skills", "context", "evals", "ci", "stats"]);

interface AgentEditorProps {
  agent: Agent;
  tab: string;
  onTab: (tab: string) => void;
}

export function AgentEditor({ agent, tab, onTab }: AgentEditorProps) {
  const t = useTranslations("agents");
  const tabs = TABS.map((tb) => ({ key: tb.key, label: t(tb.labelKey), icon: tb.icon }));
  return (
    <div style={s.wrap}>
      <div style={s.tabsBar}>
        <Tabs tabs={tabs} value={tab} onChange={onTab} pad="0 24px" />
      </div>
      <div style={s.body}>
        {/* Keyed by agent: opening another agent starts a fresh form. */}
        {tab === "skills" && <SkillsTab key={agent.id} agentId={agent.id} />}
        {tab === "context" && <ContextTab key={agent.id} agentId={agent.id} />}
        {tab === "ci" && <CiTab key={agent.id} agent={agent} />}
        {tab === "evals" && <EvalsTab key={agent.id} agent={agent} />}
        {tab === "stats" && <AgentStatsTab key={agent.id} agentId={agent.id} />}
        {!SIDE_TABS.has(tab) && <ConfigTab key={agent.id} agent={agent} />}
      </div>
    </div>
  );
}
