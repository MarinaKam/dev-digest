import { useTranslations } from "next-intl";
import { Button, EmptyState, Toggle } from "@devdigest/ui";
import type { Conflict } from "@devdigest/shared";
import { RunBadge } from "../RunBadge";
import { s } from "./styles";
import { s as common } from "../styles";

interface DisagreeBlockProps {
  groups: Conflict[];
  onlyConflicts: boolean;
  onFilter: (value: boolean) => void;
  onFinding: (runId: string, findingId: string) => void;
}

export function DisagreeBlock({ groups, onlyConflicts, onFilter, onFinding }: DisagreeBlockProps) {
  const t = useTranslations("multiAgent");
  const shown = onlyConflicts ? groups.filter((group) => group.is_conflict) : groups;
  return <section style={s.card}>
    <header style={s.header}>
      <h2 style={common.sectionTitle}>{t("disagree")}</h2>
      <div style={s.toggle}><span>{t("onlyConflicts")}</span><Toggle on={onlyConflicts} onChange={onFilter} aria-label={t("onlyConflicts")} size={16} /></div>
    </header>
    <p style={common.muted}>{t("approximate")}</p>
    {!shown.length && <EmptyState title={t("noGroups")} />}
    {shown.map((group) => <article key={group.finding_ids.join(",")} style={s.group}>
      <header style={s.groupHeader}>
        <h3 style={s.groupTitle}>{group.title}</h3><code style={common.mono}>{group.file}:{group.line}</code>
      </header>
      {group.takes.map((take) => <div key={take.run_id} style={s.take}>
        <strong style={s.agent}>{take.agent_id ? take.persona : t("unavailableAgent")}</strong>
        <RunBadge value={take.verdict} />
        <div style={s.actions}>{take.finding_ids.map((id) => <Button key={id} kind="ghost" size="sm" icon="ExternalLink" onClick={() => onFinding(take.run_id, id)}>{t("openFinding")}</Button>)}</div>
      </div>)}
    </article>)}
  </section>;
}
