import { useQueryParams } from "@/lib/query-params";
import { useAgentSkillLinks, useSetAgentSkills, useSkills } from "@/lib/hooks/skills";
import { countEnabledLinked, matchesQuery, moveLinked, orderedRows } from "../helpers";

const FILTER_PARAM = "skillsQ";

/**
 * The agent's skill links for the Skills tab: every skill in prompt order, the
 * name filter (kept in the URL), and link / unlink / reorder. Every change
 * sends the full ordered list; the server replaces the agent's set.
 */
export function useSkillLinks(agentId: string) {
  const skillsQuery = useSkills();
  const linksQuery = useAgentSkillLinks(agentId);
  const setSkills = useSetAgentSkills();
  const params = useQueryParams();
  const query = params.get(FILTER_PARAM) ?? "";

  const skills = skillsQuery.data ?? [];
  const rows = orderedRows(
    skills,
    (linksQuery.data ?? []).map((l) => l.skill_id),
  );
  // Ids of the rendered linked rows: a link whose skill is gone is neither moved nor sent.
  const linkedIds = rows.filter((r) => r.linked).map((r) => r.skill.id);

  // One change at a time: each builds the full ordered list from the links it
  // sees, so a second change sent before the first is saved would undo it.
  const busy = setSkills.isPending;
  const save = (skillIds: string[]) => {
    if (busy) return;
    setSkills.mutate({ agentId, skillIds });
  };

  return {
    loading: skillsQuery.isLoading || linksQuery.isLoading,
    loadFailed: skillsQuery.isError || linksQuery.isError,
    retry: () => {
      skillsQuery.refetch();
      linksQuery.refetch();
    },
    skills,
    linkedIds,
    enabledLinked: countEnabledLinked(skills, linkedIds),
    visible: rows.filter((r) => matchesQuery(r.skill, query)),
    query,
    setQuery: (value: string) => params.set(FILTER_PARAM, value === "" ? null : value),
    busy,
    saveFailed: setSkills.isError,
    toggle: (id: string, on: boolean) => save(on ? [...linkedIds, id] : linkedIds.filter((x) => x !== id)),
    move: (from: number, to: number) => {
      if (from !== to && to >= 0 && to < linkedIds.length) save(moveLinked(linkedIds, from, to));
    },
  };
}
