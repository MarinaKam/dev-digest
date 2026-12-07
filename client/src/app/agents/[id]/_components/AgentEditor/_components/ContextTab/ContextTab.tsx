/* ContextTab — the project documents attached to the agent, in prompt order.
   Check a document to attach it (it goes last), drag or move a row to reorder.
   Every change sends the full ordered list; the footer shows the per-run total. */
"use client";

import { useTranslations } from "next-intl";
import { Badge, Button, EmptyState, ErrorState, Skeleton, TextInput } from "@devdigest/ui";
import { ContextDocRows, ContextPreviewDrawer } from "@/components/project-context";
import { formatCompactTokens } from "@/lib/project-context";
import { useAgentContextTab } from "./hooks/useAgentContextTab";
import { s } from "./styles";

interface ContextTabProps {
  agentId: string;
}

export function ContextTab({ agentId }: ContextTabProps) {
  const t = useTranslations("context.agentTab");
  const ctx = useAgentContextTab(agentId);

  if (ctx.loading) {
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
  if (ctx.loadFailed || ctx.noRepo) {
    return (
      <div style={s.wrap}>
        <ErrorState body={t("loadError")} onRetry={ctx.noRepo ? undefined : ctx.retry} />
      </div>
    );
  }
  if (ctx.docsCount === 0 && ctx.attachedCount === 0) {
    return (
      <div style={s.wrap}>
        <EmptyState icon="FileText" title={t("empty.title")} body={t("empty.body")} />
        <div style={s.refresh}>
          <Button onClick={ctx.refresh}>{t("refresh")}</Button>
        </div>
      </div>
    );
  }

  const { totals } = ctx;
  return (
    <div style={s.wrap}>
      <div style={s.header}>
        <h2 style={s.h2}>{t("title")}</h2>
        <Badge>{t("attached", { attached: ctx.attachedCount, total: ctx.docsCount })}</Badge>
      </div>
      <div style={s.filter}>
        <TextInput
          value={ctx.query}
          onChange={ctx.setQuery}
          placeholder={t("filterPlaceholder")}
          aria-label={t("filterLabel")}
        />
      </div>
      <p style={s.hint}>{t("hint")}</p>
      {ctx.saveFailed && (
        <p role="alert" style={s.error}>
          {t("saveError")}
        </p>
      )}
      {ctx.visible.length === 0 ? (
        <p style={s.hint}>{t("noMatch")}</p>
      ) : (
        <ContextDocRows
          rows={ctx.visible}
          onToggle={ctx.toggle}
          onMove={ctx.move}
          onReorder={ctx.reorder}
          onPreview={ctx.openPreview}
        />
      )}
      <div style={s.footer}>
        <span style={s.total(ctx.overCap)}>{t("perRun", { tokens: formatCompactTokens(totals.total) })}</span>
        {ctx.overCap && (
          <Badge color="var(--crit)" bg="var(--crit-bg)">
            {t("overCap")}
          </Badge>
        )}
        <span style={s.breakdown}>
          {t("breakdown", {
            agent: formatCompactTokens(totals.fromAgent),
            skills: formatCompactTokens(totals.fromSkills),
          })}
        </span>
        <span style={s.note}>{t("note")}</span>
      </div>
      {ctx.previewPath && ctx.repoId && (
        <ContextPreviewDrawer
          repoId={ctx.repoId}
          path={ctx.previewPath}
          attached={ctx.isPathAttached(ctx.previewPath)}
          onToggle={() => ctx.previewPath && ctx.toggle(ctx.previewPath)}
          onClose={ctx.closePreview}
        />
      )}
    </div>
  );
}
