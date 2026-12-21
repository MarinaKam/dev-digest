import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { Conflict } from "@devdigest/shared";

export function DisagreeBlock({ groups, onlyConflicts, onFilter, onFinding }: {
  groups: Conflict[]; onlyConflicts: boolean; onFilter: (value: boolean) => void; onFinding: (runId: string, findingId: string) => void;
}) {
  const t = useTranslations("multiAgent");
  const shown = onlyConflicts ? groups.filter((group) => group.is_conflict) : groups;
  return <section style={{ marginTop: 24 }}>
    <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
      <h2>{t("disagree")}</h2>
      <label><input type="checkbox" role="switch" aria-checked={onlyConflicts} checked={onlyConflicts} onChange={(event) => onFilter(event.target.checked)} /> {t("onlyConflicts")}</label>
    </header>
    <p>{t("approximate")}</p>
    {!shown.length && <p>{t("noGroups")}</p>}
    {shown.map((group) => <article key={group.finding_ids.join(",")} style={{ padding: 16, marginTop: 12, border: "1px solid var(--border)", borderRadius: 8, overflowWrap: "anywhere" }}>
      <h3>{group.title}</h3><code>{group.file}:{group.line}</code>
      {group.takes.map((take) => <div key={take.run_id} style={{ marginTop: 8 }}>
        <strong>{take.agent_id ? take.persona : t("unavailableAgent")}</strong> · {t(take.verdict)}
        {take.finding_ids.map((id) => <Button key={id} kind="ghost" size="sm" onClick={() => onFinding(take.run_id, id)}>{t("openFinding")}</Button>)}
      </div>)}
    </article>)}
  </section>;
}
