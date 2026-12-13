"use client";

import { useTranslations } from "next-intl";
import { Badge, ErrorState, Icon, Skeleton } from "@devdigest/ui";
import { ContextDocRows, ContextPreviewDrawer } from "@/components/project-context";
import { formatCompactTokens } from "@/lib/project-context";
import { serializedContext } from "./helpers";
import { useSkillContextTab } from "./hooks/useSkillContextTab";
import { s } from "./styles";

interface SkillContextTabProps {
  skillId: string;
}

/** The documents a skill pulls in for every agent that uses it (AC-11). */
export function SkillContextTab({ skillId }: SkillContextTabProps) {
  const t = useTranslations("context");
  const c = useSkillContextTab(skillId);

  if (c.error) return <ErrorState title={t("skillTab.loadError")} onRetry={c.refetch} />;
  if (c.loading) {
    return (
      <div style={s.skeletons}>
        <Skeleton height={24} width={240} />
        <Skeleton height={120} />
      </div>
    );
  }

  return (
    <div style={s.wrap}>
      <div style={s.head}>
        <h2 style={s.title}>{t("skillTab.title")}</h2>
        <Badge color="var(--text-secondary)">{t("skillTab.attached", { count: c.paths.length })}</Badge>
      </div>
      <p style={s.note}>{t("skillTab.note")}</p>
      {c.saveFailed && (
        <p role="alert" style={s.error}>
          {t("skillTab.saveError")}
        </p>
      )}
      <div style={s.search}>
        <Icon.Search size={13} style={s.searchIcon} />
        <input
          value={c.query}
          onChange={(e) => c.setQuery(e.target.value)}
          placeholder={t("skillTab.filterPlaceholder")}
          aria-label={t("skillTab.filterLabel")}
          style={s.searchInput}
        />
      </div>
      {c.rows.length === 0 && <p style={s.muted}>{t("skillTab.empty")}</p>}
      {c.rows.length > 0 && c.visibleRows.length === 0 && <p style={s.muted}>{t("skillTab.noMatch")}</p>}
      {c.visibleRows.length > 0 && (
        <ContextDocRows
          compact
          rows={c.visibleRows}
          onToggle={c.onToggle}
          onMove={c.onMove}
          onReorder={c.onReorder}
          onPreview={c.setPreviewPath}
        />
      )}
      <div style={s.footer}>{t("skillTab.total", { tokens: formatCompactTokens(c.tokens) })}</div>
      {c.paths.length > 0 && (
        <div style={s.box}>
          <div style={s.boxLabel}>{t("skillTab.serializesAs")}</div>
          <pre className="mono" style={s.boxText}>
            {serializedContext(c.paths)}
          </pre>
        </div>
      )}
      {c.previewPath && c.repoId && (
        <ContextPreviewDrawer
          repoId={c.repoId}
          path={c.previewPath}
          attached={c.paths.includes(c.previewPath)}
          onToggle={() => c.onToggle(c.previewPath as string)}
          onClose={() => c.setPreviewPath(null)}
        />
      )}
    </div>
  );
}
