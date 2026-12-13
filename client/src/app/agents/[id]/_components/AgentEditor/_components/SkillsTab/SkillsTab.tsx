/* SkillsTab — the agent's linked skills, in prompt order. Check a skill to link
   it, drag (or Alt+Arrow) a linked row to reorder. Every change sends the full
   ordered list; the server replaces the agent's set. */
"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { Badge, EmptyState, ErrorState, Skeleton, TextInput } from "@devdigest/ui";
import { SkillLinkRow } from "./_components/SkillLinkRow";
import { useRowDrag } from "./hooks/useRowDrag";
import { useSkillLinks } from "./hooks/useSkillLinks";
import { s } from "./styles";

interface SkillsTabProps {
  agentId: string;
}

export function SkillsTab({ agentId }: SkillsTabProps) {
  const t = useTranslations("agents");
  const links = useSkillLinks(agentId);
  const drag = useRowDrag(links.move);
  const { skills, linkedIds, visible, query } = links;

  if (links.loading) {
    return (
      <div style={s.wrap}>
        <div style={s.skeletons}>
          <Skeleton height={38} />
          <Skeleton height={38} />
          <Skeleton height={38} />
        </div>
      </div>
    );
  }
  if (links.loadFailed) {
    return (
      <div style={s.wrap}>
        <ErrorState
          body={t("skills.loadError")}
          onRetry={links.retry}
        />
      </div>
    );
  }
  if (skills.length === 0) {
    return (
      <div style={s.wrap}>
        <EmptyState icon="Sparkles" title={t("skills.emptyTitle")} body={t("skills.emptyBody")} />
        <p style={s.hint}>
          <Link href="/skills" style={s.link}>
            {t("skills.emptyCta")}
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div style={s.wrap}>
      <div style={s.header}>
        <h2 style={s.h2}>{t("skills.title")}</h2>
        <Badge>
          {t("skills.enabledCount", {
            linked: links.enabledLinked,
            total: skills.length,
          })}
        </Badge>
      </div>
      <div style={s.filter}>
        <TextInput value={query} onChange={links.setQuery} placeholder={t("skills.filterPlaceholder")} />
      </div>
      <p style={s.hint}>{t("skills.orderHint")}</p>
      {links.saveFailed && (
        <p role="alert" style={s.error}>
          {t("skills.saveError")}
        </p>
      )}
      {visible.length === 0 && <p style={s.hint}>{t("skills.noMatches", { q: query })}</p>}
      <div style={s.list}>
        {visible.map((row) => (
          <SkillLinkRow
            key={row.skill.id}
            row={row}
            index={linkedIds.indexOf(row.skill.id)}
            busy={links.busy}
            drag={drag}
            onToggle={(on) => links.toggle(row.skill.id, on)}
            onMove={links.move}
          />
        ))}
      </div>
    </div>
  );
}
